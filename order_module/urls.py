from django.urls import path
from .views import AdminCustomerInsightsView, CancelOrderView, OrderDetailView, OrderListCreateView, OrderQuoteView, SimulateOrderPaymentView

urlpatterns = [
    path("manage/customer-insights/", AdminCustomerInsightsView.as_view(), name="admin-customer-insights"),
    path("quote/", OrderQuoteView.as_view(), name="order-quote"),
    path("", OrderListCreateView.as_view(), name="order-list-create"),
    path("<int:pk>/", OrderDetailView.as_view(), name="order-detail"),
    path("<int:pk>/cancel/", CancelOrderView.as_view(), name="order-cancel"),
    path("<int:pk>/simulate-payment/", SimulateOrderPaymentView.as_view(), name="order-simulate-payment"),
]
