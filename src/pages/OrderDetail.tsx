import { DashboardLayout } from "@/components/DashboardLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { useOrderDetail } from "@/hooks/useOrderDetail";
import { OrderHeaderCard } from "@/components/orders/OrderHeaderCard";
import { OrderEstimationSection } from "@/components/orders/OrderEstimationSection";
import { OrderStatusActionBar } from "@/components/orders/OrderStatusActionBar";
import { OrderTimelineCard } from "@/components/orders/OrderTimelineCard";
import { OrderStockSearchModal } from "@/components/orders/OrderStockSearchModal";
import { OrderUtilityModals } from "@/components/orders/OrderUtilityModals";
import { TicketEmailLogCard } from "@/components/orders/TicketEmailLogCard";

export default function OrderDetailPage() {
  const detail = useOrderDetail();

  if (detail.loading || !detail.order) {
    return (
      <DashboardLayout>
        {detail.fetchError ? (
          <Card className="border-destructive/30 bg-destructive/5">
            <CardContent className="flex flex-col items-center gap-3 p-6 text-center">
              <AlertTriangle className="h-8 w-8 text-destructive" />
              <div>
                <p className="font-medium text-destructive">Koneksi terputus atau sesi habis.</p>
                <p className="text-sm text-muted-foreground">{detail.fetchError}</p>
              </div>
              <Button
                variant="outline"
                onClick={() => {
                  detail.setFetchError(null);
                  detail.setLoading(true);
                  detail.fetchData();
                }}
              >
                <RefreshCw className="h-4 w-4 mr-2" /> Muat Ulang Data
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="p-8 text-center text-muted-foreground">Loading...</div>
        )}
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="max-w-3xl mx-auto space-y-4 print:max-w-none print:mx-0 print:p-4 print:mb-0 print:h-auto">
        <OrderHeaderCard detail={detail} />
        <OrderEstimationSection detail={detail} />
        <OrderStatusActionBar detail={detail} />
        <OrderTimelineCard detail={detail} />
        <TicketEmailLogCard orderId={detail.order.id} />
      </div>

      <OrderStockSearchModal detail={detail} />
      <OrderUtilityModals detail={detail} />
    </DashboardLayout>
  );
}
