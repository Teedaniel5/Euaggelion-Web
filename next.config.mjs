/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  eslint: { ignoreDuringBuilds: true },
  serverExternalPackages: ["ws"],
  // The Prisma client is generated into a custom ./generated/prisma directory.
  // Next.js file tracing can miss the query engine binary in page (RSC)
  // lambdas on Vercel while API route lambdas trace it correctly - which made
  // every authenticated page redirect to /login even with a valid session.
  // Force-include the whole generated client (engine included) in every bundle.
  outputFileTracingIncludes: {
    "/**": ["./generated/prisma/**/*"],
  },
};

export default nextConfig;
