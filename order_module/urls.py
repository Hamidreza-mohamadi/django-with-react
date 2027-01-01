from django.urls import path
from .views import AdminCustomerInsightsView, AdminOrderItemCancelView, AdminOrderShippingView, CancelOrderView, OrderDetailView, OrderListCreateView, OrderQuoteView, SimulateOrderPaymentView

urlpatterns = [
    path("manage/customer-insights/", AdminCustomerInsightsView.as_view(), name="admin-customer-insights"),
    path("manage/shipping/", AdminOrderShippingView.as_view(), name="admin-order-shipping"),
    path("manage/shipping/<int:pk>/", AdminOrderShippingView.as_view(), name="admin-order-shipping-detail"),
    path("manage/shipments/<int:pk>/", AdminOrderShippingView.as_view(), name="admin-shipment-detail"),
    path("manage/order-items/<int:pk>/cancel/", AdminOrderItemCancelView.as_view(), name="admin-order-item-cancel"),
    path("quote/", OrderQuoteView.as_view(), name="order-quote"),
    path("", OrderListCreateView.as_view(), name="order-list-create"),
    path("<int:pk>/", OrderDetailView.as_view(), name="order-detail"),
    path("<int:pk>/cancel/", CancelOrderView.as_view(), name="order-cancel"),
    path("<int:pk>/simulate-payment/", SimulateOrderPaymentView.as_view(), name="order-simulate-payment"),
]
