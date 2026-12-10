import { NextResponse, type NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  const requestHeaders = new Headers(request.headers);
  const pathname = request.nextUrl.pathname;
  const search = request.nextUrl.search || "";
  requestHeaders.set("x-pathname", pathname);
  requestHeaders.set("x-next-path", `${pathname}${search}`);

  return NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
}

export const config = {
  matcher: [
    "/admin/:path*",
    "/business/:path*",
    "/pro/:path*",
    "/dashboard/:path*",
    "/jobs/post",
  ],
};
