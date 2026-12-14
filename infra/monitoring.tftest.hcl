mock_provider "google" {}

variables {
  project_id = "example-project"
}

run "monitoring_is_off_by_default" {
  command = plan
  assert {
    condition = (
      length(google_monitoring_alert_policy.five_xx) == 0 &&
      length(google_monitoring_notification_channel.email) == 0 &&
      length(google_billing_budget.monthly) == 0 &&
      length(google_monitoring_uptime_check_config.health) == 0
    )
    error_message = "Monitoring must stay disabled without explicit inputs."
  }
}

run "monitoring_requires_an_email" {
  command = plan
  variables {
    monitoring_enabled = true
  }
  expect_failures = [var.alert_email]
}

run "monitoring_plans_alerts_and_budget" {
  command = apply
  variables {
    monitoring_enabled = true
    alert_email        = "oncall@example.test"
    billing_account    = "000000-000000-000000"
  }
  assert {
    condition = (
      length(google_monitoring_alert_policy.five_xx) == 1 &&
      length(google_monitoring_alert_policy.latency) == 1 &&
      length(google_monitoring_alert_policy.instance_saturation) == 1 &&
      length(google_monitoring_alert_policy.uptime) == 0 &&
      length(google_monitoring_uptime_check_config.health) == 0 &&
      google_monitoring_alert_policy.five_xx[0].conditions[0].condition_threshold[0].threshold_value == 5 &&
      google_billing_budget.monthly[0].amount[0].specified_amount[0].units == "100" &&
      length(google_billing_budget.monthly[0].threshold_rules) == 3
    )
    error_message = "Alerts and the budget must plan with explicit inputs; uptime needs the edge."
  }
}

run "uptime_requires_the_edge" {
  command = apply
  variables {
    monitoring_enabled = true
    alert_email        = "oncall@example.test"
    edge_enabled       = true
    domain             = "api.example.test"
    release = {
      image                 = "us-central1-docker.pkg.dev/example-project/core-ai-native/api@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
      database_version      = "2"
      clerk_version         = "3"
      clerk_publishable_key = "pk_live_fixture"
    }
  }
  assert {
    condition = (
      length(google_monitoring_uptime_check_config.health) == 1 &&
      length(google_monitoring_alert_policy.uptime) == 1
    )
    error_message = "Uptime check and alert must exist only when the edge serves the domain."
  }
}

run "budget_requires_a_billing_account" {
  command = plan
  variables {
    monitoring_enabled = true
    alert_email        = "oncall@example.test"
  }
  assert {
    condition     = length(google_billing_budget.monthly) == 0
    error_message = "No budget without a billing account."
  }
}
