import os
from django.http import JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_POST
from frames import issue


@never_cache
@require_POST
def report_session(request):
    if request.headers.get("Origin") != os.environ["APP_ORIGIN"]:
        return JsonResponse({}, status=403)
    tenant = getattr(request, "report_tenant", None)
    if not request.user.is_authenticated or not tenant:
        return JsonResponse({}, status=401)
    try:
        return JsonResponse(issue(tenant))
    except (OSError, ValueError, KeyError):
        return JsonResponse({}, status=502)
