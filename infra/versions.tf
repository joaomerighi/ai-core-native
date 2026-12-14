terraform {
  required_version = ">= 1.9.0"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
  }

  # Remote state with locking: enable once the bucket exists.
  # backend "gcs" {
  #   bucket = "your-tf-state-bucket"
  #   prefix = "core-ai-native/api"
  # }
}

provider "google" {
  project = var.project_id
  region  = var.region
}
