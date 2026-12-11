resource "google_service_account" "api" {
  depends_on   = [google_project_service.enabled]
  account_id   = "core-api-runtime"
  display_name = "Core AI-Native API runtime"
}
