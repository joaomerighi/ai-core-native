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

variable "feature_flags" {
  type        = string
  default     = ""
  description = "Comma-separated allowlisted flags (validated by the API at startup)."
}

variable "monitoring_enabled" {
  type        = bool
  default     = false
  description = "Create Cloud Monitoring alerts, the uptime check and the budget."
}

variable "alert_email" {
  type        = string
  default     = null
  description = "On-call email for Monitoring notifications."
  validation {
    condition = !var.monitoring_enabled || (
      var.alert_email != null &&
      can(regex("^[^@ ]+@[^@ ]+\\.[a-z]{2,}$", var.alert_email))
    )
    error_message = "alert_email must be a valid email when monitoring_enabled is true."
  }
}

variable "billing_account" {
  type        = string
  default     = null
  description = "Billing account ID for the budget, e.g. XXXXXX-XXXXXX-XXXXXX."
  validation {
    condition = var.billing_account == null || can(regex(
      "^[0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6}$", var.billing_account
    ))
    error_message = "billing_account must look like XXXXXX-XXXXXX-XXXXXX."
  }
}

variable "monthly_budget_usd" {
  type    = number
  default = 100
  validation {
    condition     = var.monthly_budget_usd > 0 && var.monthly_budget_usd <= 1000000
    error_message = "monthly_budget_usd must be positive and below one million."
  }
}

variable "edge_enabled" {
  type        = bool
  default     = false
  description = "Create the global HTTPS load balancer and Cloud Armor edge. Requires a release and a domain."
  validation {
    condition     = !var.edge_enabled || var.release != null
    error_message = "edge_enabled requires release inputs so the Cloud Run service exists."
  }
}

variable "domain" {
  type        = string
  default     = null
  description = "Public DNS name served by the edge certificate."
  validation {
    condition = var.edge_enabled ? (
      var.domain != null && length(var.domain) <= 253 &&
      can(regex("^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,}$", var.domain))
    ) : true
    error_message = "domain must be a lowercase DNS name when edge_enabled is true."
  }
}

variable "edge_rate_limit_per_minute" {
  type    = number
  default = 600
  validation {
    condition     = var.edge_rate_limit_per_minute >= 1 && var.edge_rate_limit_per_minute <= 100000 && floor(var.edge_rate_limit_per_minute) == var.edge_rate_limit_per_minute
    error_message = "edge_rate_limit_per_minute must be an integer from 1 to 100000."
  }
}
