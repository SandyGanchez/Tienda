variable "aws_region" {
  description = "Región de AWS para desplegar la infraestructura"
  type        = string
  default     = "us-east-1"
}

variable "bucket_name" {
  description = "Nombre del bucket S3 para alojar el frontend estático"
  type        = string
  default     = "tienda-donapaty-frontend"
}

variable "environment" {
  description = "Entorno de despliegue (production, staging, dev)"
  type        = string
  default     = "production"
}

variable "app_name" {
  description = "Identificador base de la aplicación"
  type        = string
  default     = "tienda-donapaty"
}

variable "jwt_secret" {
  description = "Clave secreta para firmar tokens JWT (sin default en el repo; rotar en terraform.tfvars local)"
  type        = string
  sensitive   = true

  validation {
    condition = (
      length(trimspace(var.jwt_secret)) >= 32 &&
      sha256(var.jwt_secret) != "47712ae45cc12333bc2f7fc37442fc95e42bde1056b8ff0060429662f71810a1" &&
      replace(var.jwt_secret, "CAMBIAR", "") == var.jwt_secret
    )
    error_message = "jwt_secret debe tener al menos 32 caracteres y no puede ser el valor por defecto antiguo."
  }
}

variable "google_client_id" {
  description = "Google Client ID para autenticación OAuth"
  type        = string

  validation {
    condition     = length(trimspace(var.google_client_id)) > 0 && replace(var.google_client_id, "CAMBIAR", "") == var.google_client_id
    error_message = "google_client_id es obligatorio y no puede ser un placeholder CAMBIAR."
  }
}

variable "google_client_secret" {
  description = "Google Client Secret para autenticación OAuth (sin default en el repo)"
  type        = string
  sensitive   = true

  validation {
    condition     = length(trimspace(var.google_client_secret)) > 0 && replace(var.google_client_secret, "CAMBIAR", "") == var.google_client_secret
    error_message = "google_client_secret es obligatorio y no puede ser un placeholder CAMBIAR."
  }
}

variable "hashids_salt" {
  description = "Salt para ofuscación de IDs (sin default en el repo; rotar en terraform.tfvars local)"
  type        = string
  sensitive   = true

  validation {
    condition = (
      length(trimspace(var.hashids_salt)) >= 16 &&
      sha256(var.hashids_salt) != "d907f438b288cd2301592f7993d30dccd7c313e9a46674c21a8553383d0788ae" &&
      replace(var.hashids_salt, "CAMBIAR", "") == var.hashids_salt
    )
    error_message = "hashids_salt debe tener al menos 16 caracteres y no puede ser el valor por defecto antiguo."
  }
}

variable "uploads_bucket_name" {
  description = "Nombre del bucket S3 para almacenamiento de imágenes y comprobantes"
  type        = string
  default     = "tienda-donapaty-uploads"
}

variable "default_sucursal_id" {
  description = "ID de la sucursal única configurada para la tienda"
  type        = number
  default     = 1

  validation {
    condition     = can(regex("^[0-9]+$", tostring(var.default_sucursal_id))) && var.default_sucursal_id >= 1
    error_message = "default_sucursal_id debe ser un entero positivo."
  }
}

variable "frontend_domain_name" {
  description = "Dominio CloudFront exacto del frontend (sin esquema) para allowlist CORS/CSP; la distribución existente no se recrea (prevent_destroy)"
  type        = string
  default     = "d1a6rub2w65qdc.cloudfront.net"

  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9.-]*[a-z0-9]$", var.frontend_domain_name)) && !startswith(var.frontend_domain_name, "http")
    error_message = "frontend_domain_name debe ser un dominio sin esquema ni ruta."
  }
}

variable "native_app_hostname" {
  description = "Hostname HTTPS del WebView Capacitor (app.donapaty.local) incluido en allowlist CORS/S3; debe coincidir con capacitor.config.ts"
  type        = string
  default     = "app.donapaty.local"

  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9.-]*[a-z0-9]$", var.native_app_hostname)) && !startswith(var.native_app_hostname, "http")
    error_message = "native_app_hostname debe ser un dominio sin esquema ni ruta."
  }
}

variable "ops_profile" {
  description = "Perfil de operación: free (default; sin SNS, alarmas ni AWS Budget) o basic (activa SNS + alarmas + Budget)"
  type        = string
  default     = "free"

  validation {
    condition     = contains(["free", "basic"], var.ops_profile)
    error_message = "ops_profile debe ser 'free' o 'basic'."
  }
}

variable "alert_email" {
  description = "Correo del dueño para la suscripción SNS de alarmas y alertas de presupuesto (usado solo con ops_profile=basic)"
  type        = string
  default     = "admin@tienda.com"

  validation {
    condition     = can(regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$", var.alert_email))
    error_message = "alert_email debe ser un correo electrónico válido."
  }
}

variable "monthly_budget_limit_usd" {
  description = "Límite mensual (USD) del presupuesto AWS Budget (gratis; solo alertas)"
  type        = number
  default     = 5

  validation {
    condition     = var.monthly_budget_limit_usd > 0 && var.monthly_budget_limit_usd <= 100
    error_message = "monthly_budget_limit_usd debe estar entre 0 y 100 USD."
  }
}

variable "lambda_log_retention_days" {
  description = "Retención en días del log group de la Lambda (mantener corta para free tier)"
  type        = number
  default     = 14

  validation {
    condition     = contains([1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365], var.lambda_log_retention_days)
    error_message = "lambda_log_retention_days debe ser un valor de retención válido de CloudWatch Logs."
  }
}

variable "api_throttling_rate_limit" {
  description = "Límite sostenido (requests/s) del stage HTTP API de API Gateway (sin WAF)"
  type        = number
  default     = 25

  validation {
    condition     = var.api_throttling_rate_limit >= 1
    error_message = "api_throttling_rate_limit debe ser mayor o igual a 1."
  }
}

variable "api_throttling_burst_limit" {
  description = "Ráfaga máxima de requests del stage HTTP API de API Gateway (sin WAF)"
  type        = number
  default     = 50

  validation {
    condition     = var.api_throttling_burst_limit >= 1
    error_message = "api_throttling_burst_limit debe ser mayor o igual a 1."
  }
}
