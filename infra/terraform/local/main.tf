# The platform pieces of the local cluster: what a platform team would hand to the application team.
# DevTrack itself is applied by scripts/deploy-local.mjs, because it changes with every release and this does not.
terraform {
  required_version = ">= 1.10"
  required_providers {
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = "~> 3.0"
    }
  }
}

provider "kubernetes" {
  config_path = var.kubeconfig
}

variable "kubeconfig" {
  type        = string
  description = "Kubeconfig of the local cluster. npm run platform:up writes it to .tmp/kubeconfig."
}

locals {
  namespace = kubernetes_namespace_v1.devtrack.metadata[0].name
  # Who may open connections to whom. Everything that is not listed is refused.
  allowed = {
    web      = { from = [], ingress = true, ports = [8080] }
    api      = { from = ["web"], ingress = false, ports = [4000] }
    db       = { from = ["api", "worker", "migrate"], ingress = false, ports = [5432] }
    redis    = { from = ["api", "worker"], ingress = false, ports = [6379] }
    rabbitmq = { from = ["worker"], ingress = false, ports = [5672] }
    mailpit  = { from = ["worker"], ingress = false, ports = [1025] }
  }
}

resource "kubernetes_namespace_v1" "devtrack" {
  metadata {
    name = "devtrack"
    labels = {
      "app.kubernetes.io/managed-by" = "terraform"
      # Pods that ask for root or extra rights are refused.
      "pod-security.kubernetes.io/enforce" = "restricted"
    }
  }
}

# A mistake in one release cannot take all memory of the laptop.
resource "kubernetes_resource_quota_v1" "devtrack" {
  metadata {
    name      = "devtrack"
    namespace = local.namespace
  }
  spec {
    hard = {
      "requests.memory" = "2Gi"
      "limits.memory"   = "4Gi"
      "requests.cpu"    = "2"
      "pods"            = "20"
    }
  }
}

resource "kubernetes_network_policy_v1" "deny_by_default" {
  metadata {
    name      = "deny-by-default"
    namespace = local.namespace
  }
  spec {
    pod_selector {}
    policy_types = ["Ingress"]
  }
}

resource "kubernetes_network_policy_v1" "allow" {
  for_each = local.allowed
  metadata {
    name      = "to-${each.key}"
    namespace = local.namespace
  }
  spec {
    policy_types = ["Ingress"]
    pod_selector {
      match_labels = { app = each.key }
    }
    ingress {
      dynamic "from" {
        for_each = each.value.from
        content {
          pod_selector {
            match_labels = { app = from.value }
          }
        }
      }
      dynamic "from" {
        for_each = each.value.ingress ? ["ingress-nginx"] : []
        content {
          namespace_selector {
            match_labels = { "kubernetes.io/metadata.name" = from.value }
          }
        }
      }
      dynamic "ports" {
        for_each = each.value.ports
        content {
          port     = ports.value
          protocol = "TCP"
        }
      }
    }
  }
}

output "namespace" {
  value = local.namespace
}
