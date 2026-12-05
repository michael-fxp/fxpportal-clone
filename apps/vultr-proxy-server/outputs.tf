output "proxy_ip" {
  description = "Public IPv4. Point the GoDaddy A record for proxy_domain here, and use it in the Cloudflare Access Bypass policy (<ip>/32)."
  value       = vultr_instance.proxy.main_ip
}

output "ssh_command" {
  description = "SSH into the server (only from admin_cidrs)."
  value       = "ssh root@${vultr_instance.proxy.main_ip}"
}

output "test_curl" {
  description = "Check the portal through the proxy once DNS resolves."
  value       = "curl -I https://${var.proxy_domain}/"
}

output "bootstrap_script" {
  description = "The first-boot script (user_data). If it did not run, pipe it to the server: ./tofu.sh output -raw bootstrap_script | ssh root@<ip> sh"
  value       = local.bootstrap
}
