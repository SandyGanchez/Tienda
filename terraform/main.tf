terraform {
  required_version = ">= 1.7.0"

  # Estado remoto cifrado (SSE-S3 en bucket privado) con lock en DynamoDB.
  backend "s3" {
    bucket         = "tienda-donapaty-tfstate-293626296338"
    key            = "tienda-donapaty/terraform.tfstate"
    region         = "us-east-1"
    encrypt        = true
    dynamodb_table = "tienda-donapaty-tfstate-lock"
  }

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.4"
    }
  }
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Project     = "Tienda-Dona-Paty"
      Environment = var.environment
      ManagedBy   = "Terraform"
    }
  }
}
