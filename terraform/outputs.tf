output "s3_bucket_name" {
  description = "Nombre del bucket S3 para el frontend"
  value       = aws_s3_bucket.frontend.id
}

output "cloudfront_distribution_id" {
  description = "ID de la distribución de CloudFront"
  value       = aws_cloudfront_distribution.frontend.id
}

output "cloudfront_domain_name" {
  description = "Dominio público generado por CloudFront"
  value       = aws_cloudfront_distribution.frontend.domain_name
}

output "frontend_url" {
  description = "URL HTTPS pública del frontend desplegado"
  value       = "https://${aws_cloudfront_distribution.frontend.domain_name}"
}

output "deploy_command_hint" {
  description = "Comando sugerido para sincronizar el build de Angular a S3 e invalidar cache (usa AWS_PROFILE del entorno)"
  value       = "aws s3 sync ../www/ s3://${aws_s3_bucket.frontend.id} --delete && aws cloudfront create-invalidation --distribution-id ${aws_cloudfront_distribution.frontend.id} --paths '/*'"
}

output "dynamodb_table_name" {
  description = "Nombre de la tabla DynamoDB Single-Table"
  value       = aws_dynamodb_table.tienda.name
}

output "lambda_function_name" {
  description = "Nombre de la funcion Lambda del backend"
  value       = aws_lambda_function.api.function_name
}

output "api_gateway_endpoint" {
  description = "URL publica HTTPS del API Gateway HTTP API"
  value       = aws_apigatewayv2_api.http_api.api_endpoint
}

output "uploads_bucket_name" {
  description = "Bucket S3 privado de uploads (productos, tienda y comprobantes)"
  value       = aws_s3_bucket.uploads.id
}

output "uploads_cdn_url" {
  description = "URL base de CloudFront para archivos publicos de uploads (/uploads/productos, /uploads/tienda)"
  value       = "https://${aws_cloudfront_distribution.frontend.domain_name}"
}

output "api_same_origin_url" {
  description = "URL de la API vía CloudFront same-origin (/api/*)"
  value       = "https://${aws_cloudfront_distribution.frontend.domain_name}/api"
}

output "alerts_topic_arn" {
  description = "ARN del topic SNS de alarmas operativas (null mientras enable_ops_alerts=false)"
  value       = var.enable_ops_alerts ? aws_sns_topic.alerts[0].arn : null
}

output "csp_policy" {
  description = "Content-Security-Policy aplicada por la distribución CloudFront"
  value       = local.content_security_policy
}

