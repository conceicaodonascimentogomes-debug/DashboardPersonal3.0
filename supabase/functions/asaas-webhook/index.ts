import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});
function safeEqual(a:string,b:string){const x=new TextEncoder().encode(a),y=new TextEncoder().encode(b);if(x.length!==y.length)return false;let d=0;for(let i=0;i<x.length;i++)d|=x[i]^y[i];return d===0}
function addCycle(from:Date,plan:string){const d=new Date(from);if(plan==="monthly")d.setUTCMonth(d.getUTCMonth()+1);else d.setUTCFullYear(d.getUTCFullYear()+1);return d}
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const expected=Deno.env.get("ASAAS_WEBHOOK_TOKEN")??"",received=req.headers.get("asaas-access-token")??"";
 if(!expected||!safeEqual(received,expected))return reply({error:"Unauthorized"},401);
 let body:Record<string,any>;try{body=await req.json()}catch{return reply({error:"Invalid JSON"},400)}
 const eventId=typeof body.id==="string"?body.id:"",event=typeof body.event==="string"?body.event:"";
 if(!eventId||!event)return reply({error:"Missing event id or type"},400);
 const url=Deno.env.get("SUPABASE_URL")??"",service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"";
 if(!url||!service){console.error("Missing Supabase service environment");return reply({error:"Server configuration error"},500)}
 const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const updateOrder=async(id:string,patch:Record<string,unknown>,pendingOnly=false)=>{
  let query=db.from("billing_orders").update(patch).eq("id",id);
  if(pendingOnly)query=query.eq("status","pending");
  const {data,error}=await query.select("id").maybeSingle();
  if(error)throw error;
  return data;
 };
 const checkout=body.checkout&&typeof body.checkout==="object"?body.checkout:{};
 const payment=body.payment&&typeof body.payment==="object"?body.payment:{};
 const subscription=body.subscription&&typeof body.subscription==="object"?body.subscription:{};
 const checkoutId=typeof checkout.id==="string"?checkout.id:null;
 const customerId=[checkout.customer,payment.customer,subscription.customer].find(v=>typeof v==="string"&&v.length>0)??null;
 const external=[checkout.externalReference,payment.externalReference,subscription.externalReference].find(v=>typeof v==="string"&&v.length>0)??null;
 const {data:inserted,error:insertErr}=await db.from("asaas_webhook_events").insert({asaas_event_id:eventId,event_type:event,checkout_id:checkoutId,payload:body}).select("id").maybeSingle();
 let eventRow:any=inserted;
 if(insertErr?.code==="23505"){
  const {data,error}=await db.from("asaas_webhook_events").select("id,processed_at").eq("asaas_event_id",eventId).maybeSingle();
  if(error||!data)return reply({error:"Could not load duplicate event"},500);
  if(data.processed_at)return reply({received:true,duplicate:true});
  eventRow=data;
 }else if(insertErr||!eventRow){console.error("Webhook persistence failed",insertErr?.message);return reply({error:"Could not persist event"},500)}
 try{
  let q=db.from("billing_orders").select("*").limit(1);
  if(external)q=q.eq("external_reference",external);
  else if(checkoutId)q=q.eq("asaas_checkout_id",checkoutId);
  else if(typeof payment.subscription==="string")q=q.eq("asaas_subscription_id",payment.subscription);
  else if(typeof subscription.id==="string")q=q.eq("asaas_subscription_id",subscription.id);
  else if(customerId)q=q.eq("asaas_customer_id",customerId).order("created_at",{ascending:false});
  else q=null as any;
  let order:any=null;
  if(q){const {data,error}=await q.maybeSingle();if(error)throw error;order=data}
  if(order){
   const now=new Date();
   const subId=typeof subscription.id==="string"?subscription.id:typeof checkout.subscription==="string"?checkout.subscription:typeof payment.subscription==="string"?payment.subscription:null;
   const patch:Record<string,unknown>={updated_at:now.toISOString()};
   if(customerId)patch.asaas_customer_id=customerId;
   if(subId)patch.asaas_subscription_id=subId;
   if(event==="CHECKOUT_PAID"){
    patch.status="active";patch.current_period_start=now.toISOString();patch.current_period_end=addCycle(now,order.plan).toISOString();
    await updateOrder(order.id,patch);
   }else if(event==="CHECKOUT_CANCELED"||event==="CHECKOUT_EXPIRED"){
    patch.status=event==="CHECKOUT_CANCELED"?"canceled":"expired";
    await updateOrder(order.id,patch,true);
   }else if(event==="SUBSCRIPTION_CREATED"||event==="SUBSCRIPTION_UPDATED"){
    if(subscription.status==="ACTIVE"&&order.status==="active")patch.status="active";
    else if(subscription.status==="INACTIVE"||subscription.deleted===true)patch.status="canceled";
    await updateOrder(order.id,patch);
   }else if(event==="PAYMENT_CONFIRMED"||event==="PAYMENT_RECEIVED"){
    const end=order.current_period_end?new Date(order.current_period_end):now;
    if(end<=now){patch.current_period_end=addCycle(now,order.plan).toISOString()}
    patch.status="active";
    const pid=typeof payment.id==="string"?payment.id:null;if(pid)patch.last_payment_id=pid;
    await updateOrder(order.id,patch);
   }else if(event==="PAYMENT_OVERDUE"){
    patch.status="past_due";await updateOrder(order.id,patch);
   }else if(event==="PAYMENT_REFUNDED"||event==="PAYMENT_PARTIALLY_REFUNDED"){
    patch.status="refunded";await updateOrder(order.id,patch);
   }else if(event==="PAYMENT_CHARGEBACK_REQUESTED"||event==="PAYMENT_CHARGEBACK_DISPUTE"){
    patch.status="past_due";await updateOrder(order.id,patch);
   }else if(event==="SUBSCRIPTION_DELETED"||event==="SUBSCRIPTION_INACTIVATED"){
    patch.status="canceled";await updateOrder(order.id,patch);
   }
  }else if(["CHECKOUT_PAID","SUBSCRIPTION_CREATED","PAYMENT_CONFIRMED","PAYMENT_RECEIVED"].includes(event)){
   console.error("Could not match billing order for webhook",event,eventId,external,checkoutId,customerId);
   throw new Error("Could not match billing order for important webhook event");
  }
  const {error:doneErr}=await db.from("asaas_webhook_events").update({processed_at:new Date().toISOString(),processing_error:null}).eq("id",eventRow.id);
  if(doneErr)throw doneErr;
  return reply({received:true,processed:true});
 }catch(e){
  const message=e instanceof Error?e.message:String(e);console.error("Webhook processing failed",eventId,message);
  await db.from("asaas_webhook_events").update({processing_error:message.slice(0,1000)}).eq("id",eventRow.id);
  return reply({error:"Webhook processing failed; retry requested"},500)
 }
});