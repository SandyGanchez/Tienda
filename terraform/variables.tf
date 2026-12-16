variable "aws_region" {
  description = "Región de AWS para desplegar la infraestructura"
  type        = string
  default     = "us-east-1"
}

variable "aws_profile" {
  description = "Perfil de AWS CLI a utilizar"
  type        = string
  default     = "terra-profile"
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
