mock_provider "google" {}

variables {
  project_id = "example-project"
}

run "bootstrap" {
  command = plan
  assert {
    condition     = length(google_cloud_run_v2_service.api) == 0
    error_message = "Bootstrap must not require an image or populated secrets."
  }
}

run "release" {
  command = plan
  variables {
    release = {
      image                 = "us-central1-docker.pkg.dev/example-project/core-ai-native/api@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
      database_version      = "2"
      clerk_version         = "3"
      clerk_publishable_key = "pk_live_fixture"
    }
  }
  assert {
    condition = (
      google_cloud_run_v2_service.api[0].ingress == "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER" &&
      google_cloud_run_v2_service.api[0].template[0].containers[0].image == var.release.image &&
      { for e in google_cloud_run_v2_service.api[0].template[0].containers[0].env :
        e.name => "${e.value_source[0].secret_key_ref[0].secret}:${e.value_source[0].secret_key_ref[0].version}"
        if length(e.value_source) > 0
        } == {
        DATABASE_URL     = "database-url:2"
        CLERK_SECRET_KEY = "clerk-secret-key:3"
      }
    )
    error_message = "Release must constrain ingress and pin image and secret references."
  }
}

run "reject_mutable_image" {
  command = plan
  variables {
    release = {
      image                 = "us-central1-docker.pkg.dev/example-project/core-ai-native/api:latest"
      database_version      = "2"
      clerk_version         = "3"
      clerk_publishable_key = "pk_live_fixture"
    }
  }
  expect_failures = [var.release]
}

run "reject_latest_secret" {
  command = plan
  variables {
    release = {
      image                 = "us-central1-docker.pkg.dev/example-project/core-ai-native/api@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
      database_version      = "latest"
      clerk_version         = "3"
      clerk_publishable_key = "pk_live_fixture"
    }
  }
  expect_failures = [var.release]
}
