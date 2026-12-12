mock_provider "google" {}

variables {
  project_id = "example-project"
  release = {
    image                 = "us-central1-docker.pkg.dev/example-project/core-ai-native/api@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    database_version      = "2"
    clerk_version         = "3"
    clerk_publishable_key = "pk_live_fixture"
  }
}

run "edge_is_off_by_default" {
  command = plan
  assert {
    condition = (
      length(google_compute_security_policy.edge) == 0 &&
      length(google_compute_url_map.https) == 0 &&
      length(google_compute_global_forwarding_rule.https) == 0
    )
    error_message = "The edge must stay disabled without explicit release and domain inputs."
  }
}

run "edge_requires_release" {
  command = plan
  variables {
    edge_enabled = true
    release      = null
  }
  expect_failures = [var.edge_enabled]
}

run "edge_requires_domain" {
  command = plan
  variables {
    edge_enabled = true
  }
  expect_failures = [var.domain]
}

run "edge_rejects_invalid_domain" {
  command = plan
  variables {
    edge_enabled = true
    domain       = "Not A Domain"
  }
  expect_failures = [var.domain]
}

run "edge_plans_https_waf_and_redirect" {
  command = apply
  variables {
    edge_enabled = true
    domain       = "api.example.test"
  }
  assert {
    condition = (
      length(google_compute_security_policy.edge) == 1 &&
      length(google_compute_backend_service.api) == 1 &&
      length(google_compute_global_forwarding_rule.https) == 1 &&
      length(google_compute_global_forwarding_rule.http) == 1 &&
      length(google_cloud_run_v2_service_iam_member.edge_invoker) == 1 &&
      google_compute_url_map.redirect[0].default_url_redirect[0].https_redirect &&
      google_compute_ssl_policy.edge[0].min_tls_version == "TLS_1_2" &&
      one([
        for r in google_compute_security_policy.edge[0].rule :
        r.rate_limit_options[0].ban_threshold[0].count
        if length(r.rate_limit_options) > 0
      ]) == var.edge_rate_limit_per_minute * 10 &&
      length(google_compute_security_policy.edge[0].rule) == 10
    )
    error_message = "The edge must plan HTTPS, HTTP redirect, WAF and rate limiting."
  }
}
