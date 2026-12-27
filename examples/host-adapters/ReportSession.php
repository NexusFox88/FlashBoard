<?php
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;

final class ReportSession
{
    public function __invoke(Request $request)
    {
        $headers = ['Cache-Control' => 'private, no-store'];
        $origin = config('services.reports.origin');
        abort_unless($origin && $request->header('Origin') === $origin, 403);
        $tenant = $request->attributes->get('report_tenant');
        abort_unless($request->user() && $tenant, 401);
        $base = config('services.reports.url');
        $id = rawurlencode(config('services.reports.dashboard'));
        try {
            $response = Http::withoutRedirecting()->timeout(10)
                ->withToken(config('services.reports.issuer'))
                ->post("$base/api/dashboards/$id/embed", [
                    'expiresIn' => 120, 'allowedOrigins' => [$base], 'permissions' => (object) [],
                    'rowFilters' => [['field' => 'tenant', 'op' => 'eq', 'value' => $tenant]],
                ]);
            $url = $response->json('url');
            if ($response->successful() && is_string($url) && str_starts_with($url, "$base/")) {
                return new \Illuminate\Http\JsonResponse(['url' => $url], 200, $headers);
            }
        } catch (\Illuminate\Http\Client\ConnectionException $e) {
            // Do not forward upstream request details.
        }
        return new \Illuminate\Http\JsonResponse([], 502, $headers);
    }
}
