require 'net/http'
require 'uri'

class ProxyController < ApplicationController
  UPSTREAM_BASE = 'https://washington.goingtocamp.com'
  OPEN_TIMEOUT  = 10  # seconds
  READ_TIMEOUT  = 30  # seconds

  # Proxy GET /api/* to the GoingToCamp API
  def forward
    path = params[:path]
    query_string = request.query_string

    upstream_url = "#{UPSTREAM_BASE}/api/#{path}"
    upstream_url += "?#{query_string}" if query_string.present?

    uri = URI.parse(upstream_url)

    http = Net::HTTP.new(uri.host, uri.port)
    http.use_ssl = true
    http.open_timeout = OPEN_TIMEOUT
    http.read_timeout = READ_TIMEOUT

    req = Net::HTTP::Get.new(uri.request_uri)
    req['Accept'] = 'application/json'
    req['User-Agent'] = 'WACampgroundFinder/1.0'

    response = http.request(req)

    render json: response.body, status: response.code.to_i, content_type: 'application/json'
  rescue Net::OpenTimeout, Net::ReadTimeout => e
    render json: { error: 'Request to GoingToCamp timed out', detail: e.message }, status: :gateway_timeout
  rescue StandardError => e
    render json: { error: 'Proxy error', detail: e.message }, status: :bad_gateway
  end
end
