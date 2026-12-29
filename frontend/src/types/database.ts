export type UserRole = 'OWNER' | 'MANAGER' | 'TECHNICIAN' | 'CASHIER' | 'CUSTOMER';

export type ProductCategory =
  | 'mobile_phones'
  | 'button_mobiles'
  | 'displays_glass'
  | 'batteries'
  | 'audio'
  | 'accessories'
  | 'recharge_sim';

export type PaymentMethod = 'pay_in_store' | 'upi' | 'cash' | 'razorpay' | 'cashfree';
export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded';

export type RepairStatus =
  | 'received'
  | 'diagnosing'
  | 'waiting_parts'
  | 'in_repair'
  | 'ready'
  | 'delivered'
  | 'cancelled';

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: ProductCategory;
  sub_category?: string;
  brand: string;
  specs: Record<string, string>;
  price: number;
  stock_qty: number;
  is_serialized: boolean;
  image_url: string | null;
  is_active: boolean;
}

export interface CartItem {
  product: Product;
  quantity: number;
}

export interface RepairTicketSummary {
  ticket_code: string;
  customer_name: string;
  device_brand: string;
  device_model: string;
  issue_summary: string;
  status: RepairStatus;
  estimated_cost: number | null;
  updated_at: string;
}

export interface OrderSummary {
  order_number: string;
  customer_name: string;
  status: string;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  total_amount: number;
  created_at: string;
}
