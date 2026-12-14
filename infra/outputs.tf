output "service_url" {
  value = one(google_cloud_run_v2_service.api[*].uri)
}

output "runtime_service_account" {
  value = google_service_account.api.email
}

output "artifact_registry" {
  value = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.api.repository_id}"
}

output "secret_ids" {
  value = {
    database_url     = google_secret_manager_secret.database_url.secret_id
    clerk_secret_key = google_secret_manager_secret.clerk_secret_key.secret_id
  }
}

output "edge_ip" {
  value       = one(google_compute_global_address.edge[*].address)
  description = "Static IPv4 for DNS A records when the edge is enabled."
}

output "edge_domain" {
  value = var.edge_enabled ? var.domain : null
}
