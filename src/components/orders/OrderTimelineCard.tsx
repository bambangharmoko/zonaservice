import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { StatusTimeline } from "@/components/StatusTimeline";
import { OrderDetailContextValue } from "@/hooks/useOrderDetail";

interface OrderTimelineCardProps {
  detail: OrderDetailContextValue;
}

export function OrderTimelineCard({ detail }: OrderTimelineCardProps) {
  const { order, updates, enrichedUpdates, isOwner } = detail;

  if (!order) return null;

  return (
    <>
      <Card className="print:hidden">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Riwayat Update</CardTitle>
        </CardHeader>
        <CardContent>
          <StatusTimeline
            updates={updates}
            currentStatus={order.status}
            serviceType={order.service_type}
          />
        </CardContent>
      </Card>

      {isOwner && enrichedUpdates.length > 0 && (
        <Card className="print:hidden">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">📋 Log Riwayat Perubahan</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {enrichedUpdates.map((u: any, i: number) => (
                <div key={u.id || i} className="border-l-2 border-primary/30 pl-3 py-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium">{u._user_name}</span>
                    {u._username && (
                      <span className="text-xs text-muted-foreground">@{u._username}</span>
                    )}
                    <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                      {u._role}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Status → <span className="font-medium">{u.status}</span>
                    {u.cancel_type && ` (${u.cancel_type})`}
                  </p>
                  {u.description && <p className="text-xs mt-0.5">{u.description}</p>}
                  <p className="text-[10px] text-muted-foreground mt-0.5">
                    {new Date(u.created_at).toLocaleString("id-ID")}
                  </p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </>
  );
}
