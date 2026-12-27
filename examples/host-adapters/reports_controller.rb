require "net/http"
require "json"

class ReportsController < ApplicationController
  def session_url
    response.headers["Cache-Control"] = "private, no-store"
    return head :forbidden unless request.headers["Origin"] == ENV.fetch("APP_ORIGIN")
    tenant = request.env["app.report_tenant"]
    return head :unauthorized if tenant.blank?

    base = ENV.fetch("BI_URL")
    uri = URI("#{base}/api/dashboards/#{ENV.fetch('DASHBOARD')}/embed")
    req = Net::HTTP::Post.new(uri, "Content-Type" => "application/json",
      "Authorization" => "Bearer #{ENV.fetch('ISSUER')}")
    req.body = JSON.generate(expiresIn: 120, allowedOrigins: [base], permissions: {},
      rowFilters: [{field: "tenant", op: "eq", value: tenant}])
    result = Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == "https",
      open_timeout: 5, read_timeout: 10) { |http| http.request(req) }
    return head :bad_gateway unless result.is_a?(Net::HTTPSuccess)
    url = JSON.parse(result.body).fetch("url")
    return head :bad_gateway unless URI(url).origin == uri.origin
    render json: {url: url}
  rescue JSON::ParserError, KeyError, URI::InvalidURIError, IOError, SocketError, SystemCallError, Timeout::Error
    head :bad_gateway
  end
end
