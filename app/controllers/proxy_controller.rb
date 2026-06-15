require 'net/http'
require 'uri'

class ProxyController < ApplicationController
  UPSTREAM   = 'https://washington.goingtocamp.com'.freeze
  USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'.freeze
  SESSION_TTL = 1800  # refresh cookies every 30 minutes

  @@session_mutex   = Mutex.new
  @@session_cookies = nil
  @@session_at      = nil

  def forward
    ensure_session!

    qs  = request.query_string
    url = "#{UPSTREAM}/api/#{params[:path]}"
    url += "?#{qs}" if qs.present?

    uri  = URI.parse(url)
    resp = http_get(uri, cookies: @@session_cookies)

    render body: resp.body, status: resp.code.to_i, content_type: 'application/json'
  rescue Net::OpenTimeout, Net::ReadTimeout => e
    render json: { error: 'Request timed out', detail: e.message }, status: :gateway_timeout
  rescue => e
    render json: { error: 'Proxy error', detail: e.message }, status: :bad_gateway
  end

  private

  # Establish (or refresh) a session with GoingToCamp by visiting the homepage,
  # which sets the cookies the API requires.
  def ensure_session!
    @@session_mutex.synchronize do
      stale = @@session_cookies.nil? ||
              @@session_at.nil? ||
              (Time.now.to_i - @@session_at) > SESSION_TTL
      next unless stale

      cookies = []

      uri  = URI.parse(UPSTREAM)
      resp = http_get(uri, accept: 'text/html,application/xhtml+xml,*/*;q=0.8', cookies: nil)
      cookies.concat(parse_cookies(resp))

      # Follow one redirect if the homepage redirects
      if (300..308).cover?(resp.code.to_i) && resp['location']
        loc   = URI.join(UPSTREAM, resp['location'])
        resp2 = http_get(loc, accept: 'text/html,*/*', cookies: cookies.join('; '))
        cookies.concat(parse_cookies(resp2))
      end

      @@session_cookies = cookies.uniq.join('; ')
      @@session_at      = Time.now.to_i
    end
  end

  def http_get(uri, cookies: nil, accept: 'application/json, text/plain, */*')
    http             = Net::HTTP.new(uri.host, uri.port)
    http.use_ssl     = uri.scheme == 'https'
    http.open_timeout = 10
    http.read_timeout = 30

    req                  = Net::HTTP::Get.new(uri.request_uri)
    req['User-Agent']    = USER_AGENT
    req['Accept']        = accept
    req['Accept-Language'] = 'en-US,en;q=0.9'
    req['Referer']       = "#{UPSTREAM}/"
    req['Origin']        = UPSTREAM
    req['Cookie']        = cookies if cookies.present?

    http.request(req)
  end

  def parse_cookies(resp)
    (resp.get_fields('set-cookie') || []).map { |c| c.split(';').first }
  end
end
