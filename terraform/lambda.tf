data "archive_file" "lambda_zip" {
  type        = "zip"
  source_file = "${path.module}/../backend/dist/index.js"
  output_path = "${path.module}/lambda.zip"
}

resource "aws_iam_role" "lambda_exec" {
  name = "${var.app_name}-lambda-role-${var.environment}"

  lifecycle {
    prevent_destroy = true
  }

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Action = "sts:AssumeRole"
        Effect = "Allow"
        Principal = {
          Service = "lambda.amazonaws.com"
        }
      }
    ]
  })

  # Política inline mínima: sin Scan/PartiQL, S3 solo en prefijos usados,
  # logs solo en el grupo propio y DynamoDB solo tabla e índices.
  inline_policy {
    name = "${var.app_name}-lambda-inline-policy"

    policy = jsonencode({
      Version = "2012-10-17"
      Statement = [
        {
          Sid    = "CloudWatchLogsGrupoPropio"
          Effect = "Allow"
          Action = [
            "logs:CreateLogStream",
            "logs:PutLogEvents"
          ]
          Resource = "${aws_cloudwatch_log_group.lambda_api.arn}:*"
        },
        {
          Sid    = "DynamoDBTablaEIndicesUsados"
          Effect = "Allow"
          Action = [
            "dynamodb:BatchGetItem",
            "dynamodb:ConditionCheckItem",
            "dynamodb:DeleteItem",
            "dynamodb:GetItem",
            "dynamodb:PutItem",
            "dynamodb:Query",
            "dynamodb:TransactWriteItems",
            "dynamodb:UpdateItem"
          ]
          Resource = [
            aws_dynamodb_table.tienda.arn,
            "${aws_dynamodb_table.tienda.arn}/index/*"
          ]
        },
        {
          Sid    = "S3UploadsPrefijosPermitidos"
          Effect = "Allow"
          Action = [
            "s3:GetObject",
            "s3:PutObject",
            "s3:DeleteObject"
          ]
          Resource = [
            "${aws_s3_bucket.uploads.arn}/uploads/productos/*",
            "${aws_s3_bucket.uploads.arn}/uploads/tienda/*",
            "${aws_s3_bucket.uploads.arn}/comprobantes/*"
          ]
        }
      ]
    })
  }
}

resource "aws_lambda_function" "api" {
  function_name    = "${var.app_name}-api-${var.environment}"
  filename         = data.archive_file.lambda_zip.output_path
  source_code_hash = data.archive_file.lambda_zip.output_base64sha256
  handler          = "index.handler"
  runtime          = "nodejs24.x"
  role             = aws_iam_role.lambda_exec.arn
  memory_size      = 512
  timeout          = 29

  environment {
    variables = {
      NODE_ENV             = "production"
      DYNAMODB_TABLE       = aws_dynamodb_table.tienda.name
      JWT_SECRET           = var.jwt_secret
      GOOGLE_CLIENT_ID     = var.google_client_id
      GOOGLE_CLIENT_SECRET = var.google_client_secret
      AWS_BUCKET_NAME      = var.uploads_bucket_name
      UPLOADS_CDN_URL      = "https://${var.frontend_domain_name}"
      HASHIDS_SALT         = var.hashids_salt
      DEFAULT_SUCURSAL_ID  = tostring(var.default_sucursal_id)
      CLIENT_URL           = "https://${var.frontend_domain_name},${local.native_app_origin}"
      FCM_CREDENTIALS_JSON = fileexists("${path.module}/../backend/src/config/fcm-credentials.json") ? file("${path.module}/../backend/src/config/fcm-credentials.json") : ""
    }
  }

  depends_on = [aws_cloudwatch_log_group.lambda_api]

  lifecycle {
    prevent_destroy = true
  }

  tags = {
    Name        = "${var.app_name}-api-${var.environment}"
    Environment = var.environment
  }
}
