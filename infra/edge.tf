locals {
  edge_count = var.edge_enabled ? 1 : 0

  waf_rules = [
    { name = "sqli", ruleset = "sqli-v422-stable", priority = 1000 },
    { name = "xss", ruleset = "xss-v422-stable", priority = 1010 },
    { name = "rce", ruleset = "rce-v422-stable", priority = 1020 },
    { name = "lfi", ruleset = "lfi-v422-stable", priority = 1030 },
    { name = "rfi", ruleset = "rfi-v422-stable", priority = 1040 },
    { name = "scanner", ruleset = "scannerdetection-v422-stable", priority = 1050 },
    { name = "protocol", ruleset = "protocolattack-v422-stable", priority = 1060 },
    { name = "session", ruleset = "sessionfixation-v422-stable", priority = 1070 },
  ]
}

# Edge is optional and only meaningful with a release and a DNS name.
resource "google_compute_global_address" "edge" {
  depends_on = [google_project_service.enabled]
  count      = local.edge_count
  name       = "${var.service_name}-edge-ip"
}

resource "google_compute_managed_ssl_certificate" "edge" {
  depends_on = [google_project_service.enabled]
  count      = local.edge_count
  name       = "${var.service_name}-edge-cert"
  managed {
    domains = [var.domain]
  }
}

resource "google_compute_security_policy" "edge" {
  depends_on  = [google_project_service.enabled]
  count       = local.edge_count
  name        = "${var.service_name}-edge"
  description = "OWASP CRS 4.22 WAF and per-IP rate limit for the API edge"

  dynamic "rule" {
    for_each = local.waf_rules
    content {
      action      = "deny(403)"
      priority    = rule.value.priority
      description = "OWASP CRS 4.22 ${rule.value.name}"
      match {
        expr {
          expression = "evaluatePreconfiguredWaf('${rule.value.ruleset}')"
        }
      }
    }
  }

  rule {
    action      = "rate_based_ban"
    priority    = 2000
    description = "Per-IP budget for API traffic"
    match {
      expr {
        expression = "request.path.startsWith('/v1/')"
      }
    }
    rate_limit_options {
      conform_action   = "allow"
      exceed_action    = "deny(429)"
      enforce_on_key   = "IP"
      ban_duration_sec = 600
      rate_limit_threshold {
        count        = var.edge_rate_limit_per_minute
        interval_sec = 60
      }
      ban_threshold {
        # Twice the maximum allowed volume in the 5-minute window: a client
        # staying within the rate limit can never trigger the ban.
        count        = var.edge_rate_limit_per_minute * 10
        interval_sec = 300
      }
    }
  }

  rule {
    action      = "allow"
    priority    = 2147483647
    description = "default allow"
    match {
      versioned_expr = "SRC_IPS_V1"
      config {
        src_ip_ranges = ["*"]
      }
    }
  }
}

resource "google_compute_region_network_endpoint_group" "api" {
  count                 = local.edge_count
  name                  = "${var.service_name}-neg"
  region                = var.region
  network_endpoint_type = "SERVERLESS"
  cloud_run {
    service = google_cloud_run_v2_service.api[0].name
  }
}

resource "google_compute_backend_service" "api" {
  count                 = local.edge_count
  name                  = "${var.service_name}-backend"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  security_policy       = google_compute_security_policy.edge[0].id

  backend {
    group = google_compute_region_network_endpoint_group.api[0].id
  }

  log_config {
    enable      = true
    sample_rate = 0.5
  }
}

resource "google_cloud_run_v2_service_iam_member" "edge_invoker" {
  count    = local.edge_count
  name     = google_cloud_run_v2_service.api[0].name
  location = google_cloud_run_v2_service.api[0].location
  role     = "roles/run.invoker"
  member   = "allUsers"
  # Safe only with INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER: the load balancer is
  # the sole path, and the application still requires bearer authentication.
}

resource "google_compute_url_map" "https" {
  count           = local.edge_count
  name            = "${var.service_name}-url"
  default_service = google_compute_backend_service.api[0].id
}

resource "google_compute_ssl_policy" "edge" {
  depends_on      = [google_project_service.enabled]
  count           = local.edge_count
  name            = "${var.service_name}-tls"
  profile         = "MODERN"
  min_tls_version = "TLS_1_2"
}

resource "google_compute_target_https_proxy" "edge" {
  count            = local.edge_count
  name             = "${var.service_name}-https-proxy"
  url_map          = google_compute_url_map.https[0].id
  ssl_certificates = [google_compute_managed_ssl_certificate.edge[0].id]
  ssl_policy       = google_compute_ssl_policy.edge[0].id
}

resource "google_compute_global_forwarding_rule" "https" {
  count                 = local.edge_count
  name                  = "${var.service_name}-https"
  target                = google_compute_target_https_proxy.edge[0].id
  ip_address            = google_compute_global_address.edge[0].address
  port_range            = "443"
  load_balancing_scheme = "EXTERNAL_MANAGED"
}

resource "google_compute_url_map" "redirect" {
  count = local.edge_count
  name  = "${var.service_name}-redirect"
  default_url_redirect {
    https_redirect = true
    strip_query    = false
  }
}

resource "google_compute_target_http_proxy" "redirect" {
  count   = local.edge_count
  name    = "${var.service_name}-http-proxy"
  url_map = google_compute_url_map.redirect[0].id
}

resource "google_compute_global_forwarding_rule" "http" {
  count                 = local.edge_count
  name                  = "${var.service_name}-http"
  target                = google_compute_target_http_proxy.redirect[0].id
  ip_address            = google_compute_global_address.edge[0].address
  port_range            = "80"
  load_balancing_scheme = "EXTERNAL_MANAGED"
}
