locals {
  services = concat(
    [
      "run.googleapis.com",
      "artifactregistry.googleapis.com",
      "secretmanager.googleapis.com",
      "iam.googleapis.com",
    ],
    var.edge_enabled ? ["compute.googleapis.com"] : [],
    var.monitoring_enabled ? ["monitoring.googleapis.com", "billingbudgets.googleapis.com"] : [],
  )
}

resource "google_project_service" "enabled" {
  for_each           = toset(local.services)
  project            = var.project_id
  service            = each.value
  disable_on_destroy = false
}

resource "google_artifact_registry_repository" "api" {
  location      = var.region
  repository_id = "core-ai-native"
  format        = "DOCKER"
  description   = "API container images"
  depends_on    = [google_project_service.enabled]
}
