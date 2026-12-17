locals {
  ops_alerts_enabled = var.ops_profile == "basic"
}

resource "aws_cloudwatch_log_group" "lambda_api" {
  name              = "/aws/lambda/${var.app_name}-api-${var.environment}"
  retention_in_days = var.lambda_log_retention_days

  lifecycle {
    prevent_destroy = true
  }

  tags = {
    Name        = "${var.app_name}-lambda-logs-${var.environment}"
    Environment = var.environment
  }
}

data "aws_caller_identity" "current" {}

# SNS, alarmas y presupuesto quedan definidos para el perfil basic.
# Con ops_profile="free" (default) no se crean en AWS ni bloquean el apply.
resource "aws_sns_topic" "alerts" {
  count = local.ops_alerts_enabled ? 1 : 0
  name  = "${var.app_name}-alerts-${var.environment}"

  tags = {
    Name        = "${var.app_name}-alerts-${var.environment}"
    Environment = var.environment
  }
}

resource "aws_sns_topic_policy" "alerts" {
  count = local.ops_alerts_enabled ? 1 : 0
  arn   = aws_sns_topic.alerts[0].arn

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "AllowOwnerAccount"
        Effect    = "Allow"
        Principal = { AWS = data.aws_caller_identity.current.account_id }
        Action    = "sns:*"
        Resource  = aws_sns_topic.alerts[0].arn
      },
      {
        Sid       = "AllowCloudWatchAlarmsPublish"
        Effect    = "Allow"
        Principal = { Service = "cloudwatch.amazonaws.com" }
        Action    = "sns:Publish"
        Resource  = aws_sns_topic.alerts[0].arn
        Condition = {
          StringEquals = { "AWS:SourceOwner" = data.aws_caller_identity.current.account_id }
        }
      }
    ]
  })
}

resource "aws_sns_topic_subscription" "alerts_email" {
  count     = local.ops_alerts_enabled ? 1 : 0
  topic_arn = aws_sns_topic.alerts[0].arn
  protocol  = "email"
  endpoint  = var.alert_email
}

resource "aws_cloudwatch_metric_alarm" "lambda_errors" {
  count               = local.ops_alerts_enabled ? 1 : 0
  alarm_name          = "${var.app_name}-${var.environment}-lambda-errors"
  alarm_description   = "Errores en la Lambda del backend de la tienda"
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = aws_lambda_function.api.function_name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts[0].arn]

  tags = {
    Environment = var.environment
  }
}

resource "aws_cloudwatch_metric_alarm" "lambda_throttles" {
  count               = local.ops_alerts_enabled ? 1 : 0
  alarm_name          = "${var.app_name}-${var.environment}-lambda-throttles"
  alarm_description   = "Throttles en la Lambda del backend de la tienda"
  namespace           = "AWS/Lambda"
  metric_name         = "Throttles"
  dimensions          = { FunctionName = aws_lambda_function.api.function_name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts[0].arn]

  tags = {
    Environment = var.environment
  }
}

resource "aws_cloudwatch_metric_alarm" "api_5xx" {
  count             = local.ops_alerts_enabled ? 1 : 0
  alarm_name        = "${var.app_name}-${var.environment}-api-5xx"
  alarm_description = "Errores 5xx en el HTTP API (CloudFront /api)"
  namespace         = "AWS/ApiGateway"
  metric_name       = "5xx"
  dimensions = {
    ApiId = aws_apigatewayv2_api.http_api.id
    Stage = aws_apigatewayv2_stage.default.name
  }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts[0].arn]

  tags = {
    Environment = var.environment
  }
}

resource "aws_budgets_budget" "monthly" {
  count        = local.ops_alerts_enabled ? 1 : 0
  name         = "${var.app_name}-monthly-${var.environment}"
  budget_type  = "COST"
  limit_amount = tostring(var.monthly_budget_limit_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 80
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.alert_email]
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    notification_type          = "FORECASTED"
    subscriber_email_addresses = [var.alert_email]
  }
}
