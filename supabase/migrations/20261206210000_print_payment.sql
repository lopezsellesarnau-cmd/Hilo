-- Hilo (Dec 2026): paying for the printed album with Apple Pay through Stripe (Arnau's Stripe account, NL).
-- The app orders (order_book_print, 'requested'); the create-print-payment function sets the price on the server
-- and makes the PaymentIntent; Stripe's webhook (stripe-webhook) marks it 'paid'. An order left unpaid (Apple Pay
-- closed) is removed by whoever made it, so nothing waits half done.

alter table public.print_orders add column payment_intent text unique;

-- Its maker removes an order that was never paid
create function public.drop_unpaid_print(order_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.print_orders o
  using public.people p
  where o.id = order_id and o.status = 'requested' and p.id = o.created_by and p.user_id = auth.uid();
$$;

revoke all on function public.drop_unpaid_print(uuid) from public, anon;
grant execute on function public.drop_unpaid_print(uuid) to authenticated;
