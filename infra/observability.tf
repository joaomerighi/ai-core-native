locals {
  monitoring_count = var.monitoring_enabled ? 1 : 0
  budget_count     = var.monitoring_enabled && var.billing_account != null ? 1 : 0
  uptime_count     = var.monitoring_enabled && var.edge_enabled && var.domain != null ? 1 : 0
}

resource "google_monitoring_notification_channel" "email" {
  depends_on   = [google_project_service.enabled]
  count        = local.monitoring_count
  display_name = "${var.service_name} on-call"
  type         = "email"
  labels = {
    email_address = var.alert_email
  }
}

resource "google_monitoring_uptime_check_config" "health" {
  depends_on   = [google_project_service.enabled]
  count        = local.uptime_count
  display_name = "${var.service_name} health"
  timeout      = "10s"
  period       = "60s"
  http_check {
    path           = "/healthz"
    port           = 443
    use_ssl        = true
    validate_ssl   = true
    request_method = "GET"
  }
  monitored_resource {
    type = "uptime_url"
    labels = {
      project_id = var.project_id
      host       = var.domain
    }
  }
}

resource "google_monitoring_alert_policy" "five_xx" {
  count        = local.monitoring_count
  display_name = "${var.service_name} 5xx"
  combiner     = "OR"
  severity     = "ERROR"
  documentation {
    content = "Check error logs and the latest release. Runbook: docs/architecture/10.2-sre-slos-incident-response.md"
  }
  notification_channels = [google_monitoring_notification_channel.email[count.index].id]
  conditions {
    display_name = "5xx responses above 5 per 5 minutes"
    condition_threshold {
      filter          = "resource.type = \"cloud_run_revision\" AND resource.labels.service_name = \"${var.service_name}\" AND metric.type = \"run.googleapis.com/request_count\" AND metric.labels.response_code_class = \"5xx\""
      comparison      = "COMPARISON_GT"
      threshold_value = 5
      duration        = "0s"
      trigger {
        count = 1
      }
      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_DELTA"
        cross_series_reducer = "REDUCE_SUM"
        group_by_fields      = ["resource.label.service_name"]
      }
    }
  }
}

resource "google_monitoring_alert_policy" "latency" {
  count        = local.monitoring_count
  display_name = "${var.service_name} p95 latency"
  combiner     = "OR"
  severity     = "WARNING"
  documentation {
    content = "Check database and dependency latency. Runbook: docs/architecture/10.2-sre-slos-incident-response.md"
  }
  notification_channels = [google_monitoring_notification_channel.email[count.index].id]
  conditions {
    display_name = "p95 above 1s for 5 minutes"
    condition_threshold {
      filter          = "resource.type = \"cloud_run_revision\" AND resource.labels.service_name = \"${var.service_name}\" AND metric.type = \"run.googleapis.com/request_latencies\""
      comparison      = "COMPARISON_GT"
      threshold_value = 1000
      duration        = "300s"
      trigger {
        count = 1
      }
      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_PERCENTILE_95"
        cross_series_reducer = "REDUCE_MEAN"
        group_by_fields      = ["resource.label.service_name"]
      }
    }
  }
}

resource "google_monitoring_alert_policy" "instance_saturation" {
  count        = local.monitoring_count
  display_name = "${var.service_name} at max instances"
  combiner     = "OR"
  severity     = "WARNING"
  documentation {
    content = "Scale limit reached: check traffic, slow queries and quotas (10.3)."
  }
  notification_channels = [google_monitoring_notification_channel.email[count.index].id]
  conditions {
    display_name = "instance count at the configured maximum"
    condition_threshold {
      filter          = "resource.type = \"cloud_run_revision\" AND resource.labels.service_name = \"${var.service_name}\" AND metric.type = \"run.googleapis.com/container/instance_count\""
      comparison      = "COMPARISON_GE"
      threshold_value = var.max_instances
      duration        = "600s"
      trigger {
        count = 1
      }
      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_MAX"
        cross_series_reducer = "REDUCE_SUM"
        group_by_fields      = ["resource.label.service_name", "resource.label.revision_name"]
      }
    }
  }
}

resource "google_monitoring_alert_policy" "uptime" {
  count        = local.uptime_count
  display_name = "${var.service_name} uptime"
  combiner     = "OR"
  severity     = "ERROR"
  documentation {
    content = "Health check failing. Check the load balancer, certificate, DNS and the latest revision."
  }
  notification_channels = [google_monitoring_notification_channel.email[count.index].id]
  conditions {
    display_name = "two or more failed health checks"
    condition_threshold {
      filter          = "resource.type = \"uptime_url\" AND metric.type = \"monitoring.googleapis.com/uptime_check/check_passed\" AND metric.labels.check_id = \"${google_monitoring_uptime_check_config.health[count.index].uptime_check_id}\""
      comparison      = "COMPARISON_GT"
      threshold_value = 1
      duration        = "0s"
      trigger {
        count = 1
      }
      aggregations {
        alignment_period     = "1200s"
        per_series_aligner   = "ALIGN_NEXT_OLDER"
        cross_series_reducer = "REDUCE_COUNT_FALSE"
        group_by_fields      = ["resource.label.project_id"]
      }
    }
  }
}

resource "google_billing_budget" "monthly" {
  depends_on      = [google_project_service.enabled]
  count           = local.budget_count
  billing_account = var.billing_account
  display_name    = "${var.service_name} monthly"
  amount {
    specified_amount {
      currency_code = "USD"
      units         = tostring(floor(var.monthly_budget_usd))
      nanos         = floor((var.monthly_budget_usd - floor(var.monthly_budget_usd)) * 1000000000)
    }
  }
  budget_filter {
    projects = ["projects/${var.project_id}"]
  }
  threshold_rules {
    threshold_percent = 0.5
  }
  threshold_rules {
    threshold_percent = 0.8
  }
  threshold_rules {
    threshold_percent = 1.0
  }
  all_updates_rule {
    monitoring_notification_channels = [
      google_monitoring_notification_channel.email[0].id
    ]
  }
}
