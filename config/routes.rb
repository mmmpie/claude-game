Rails.application.routes.draw do
  # Proxy all /api/* requests to GoingToCamp
  get '/api/*path', to: 'proxy#forward'

  # Serve the SPA for root
  root to: proc { |_env|
    html = File.read(Rails.root.join('public', 'index.html'))
    [200, { 'Content-Type' => 'text/html' }, [html]]
  }
end
