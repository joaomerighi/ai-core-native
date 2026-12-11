variable "project_id" {
  type = string
}

variable "region" {
  type    = string
  default = "us-central1"
}

variable "service_name" {
  type    = string
  default = "core-ai-native-api"
}

variable "release" {
  description = "Omit for initial bootstrap only. Never remove from a deployed environment."
  default     = null
  type = object({
    image                 = string
    database_version      = string
    clerk_version         = string
    clerk_publishable_key = string
  })
  validation {
    condition = var.release == null ? true : try(
      startswith(var.release.image, "${var.region}-docker.pkg.dev/${var.project_id}/core-ai-native/api@") &&
      can(regex("@sha256:[0-9a-f]{64}$", var.release.image)) &&
      length(split("@", var.release.image)) == 2 &&
      can(regex("^[1-9][0-9]*$", var.release.database_version)) &&
      can(regex("^[1-9][0-9]*$", var.release.clerk_version)) &&
      can(regex("^pk_live_[A-Za-z0-9_-]+={0,2}$", var.release.clerk_publishable_key)), false
    )
    error_message = "Use the project's API digest, numeric secret versions and a live Clerk publishable key."
  }
}

variable "min_instances" {
  type    = number
  default = 0
}

variable "max_instances" {
  type    = number
  default = 4
}

variable "database_url_secret_id" {
  type    = string
  default = "database-url"
}

variable "clerk_secret_key_secret_id" {
  type    = string
  default = "clerk-secret-key"
}
