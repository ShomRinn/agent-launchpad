/** @type {import('next').NextConfig} */
const nextConfig = {
  devIndicators: false,
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  async rewrites() {
    const backendUrl = process.env.BACKEND_URL || 'http://localhost:3001';
    return [
      {
        source: '/api/:path*',
        destination: `${backendUrl}/api/:path*`,
      },
      {
        source: '/uploads/:path*',
        destination: `${backendUrl}/uploads/:path*`,
      },
    ];
  },
  // Backwards-compat for legacy bot-menu buttons that pointed at /characters/:id
  // before the route was renamed to /catalog/:id. Old menu messages already
  // delivered to users still carry the old URL.
  async redirects() {
    return [
      { source: '/characters/:id', destination: '/catalog/:id', permanent: false },
    ];
  },
}

export default nextConfig
