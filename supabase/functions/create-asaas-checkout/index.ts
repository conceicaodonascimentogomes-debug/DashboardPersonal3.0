import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const CORS={ "Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin","Content-Type":"application/json" };
const PLANS={ monthly:{amount:19.90,label:"Plano Mensal",cycle:"MONTHLY"}, annual:{amount:199.00,label:"Plano Anual",cycle:"YEARLY"} };
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:CORS});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:CORS});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const origin=req.headers.get("origin")??"";
 if(origin&&origin!=="https://dashboardpersonal30.vercel.app"&&!/^https:\/\/dashboardpersonal30-[a-z0-9-]+-aristrocatras777\.vercel\.app$/i.test(origin))return reply({error:"Origin not allowed"},403);
 const auth=req.headers.get("authorization")??"",jwt=auth.startsWith("Bearer ")?auth.slice(7):"";
 if(!jwt)return reply({error:"Authentication required"},401);
 const url=Deno.env.get("SUPABASE_URL")??"",service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"",asaas=Deno.env.get("ASAAS_API_KEY")??"";
 if(!url||!service||!asaas){console.error("Missing server configuration");return reply({error:"Billing temporarily unavailable"},503)}
 const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:authData,error:authError}=await db.auth.getUser(jwt),user=authData?.user;
 if(authError||!user)return reply({error:"Invalid or expired session"},401);
 let body:Record<string,unknown>;
 try{body=await req.json()}catch{return reply({error:"Invalid JSON"},400)}
 const key=typeof body.plan==="string"?body.plan:"";
 if(!Object.hasOwn(PLANS,key))return reply({error:"Invalid plan"},400);
 const plan=PLANS[key as keyof typeof PLANS];
 const {data:active,error:activeErr}=await db.from("billing_orders").select("id,plan,current_period_end").eq("user_id",user.id).eq("status","active").gt("current_period_end",new Date().toISOString()).order("created_at",{ascending:false}).limit(1).maybeSingle();
 if(activeErr){console.error("Active order lookup failed",activeErr.message);return reply({error:"Could not check subscription"},500)}
 if(active)return reply({error:"An active subscription already exists",activePlan:active.plan},409);
 const cutoff=new Date(Date.now()-23*60*60*1000).toISOString();
 const {data:pending,error:pendingErr}=await db.from("billing_orders").select("id,external_reference,asaas_checkout_url").eq("user_id",user.id).eq("plan",key).eq("status","pending").gt("created_at",cutoff).order("created_at",{ascending:false}).limit(1).maybeSingle();
 if(pendingErr){console.error("Pending order lookup failed",pendingErr.message);return reply({error:"Could not prepare checkout"},500)}
 let order:any=pending;
 if(order?.asaas_checkout_url)return reply({checkoutUrl:order.asaas_checkout_url,reused:true});
 if(!order){
  const {data,error}=await db.from("billing_orders").insert({user_id:user.id,plan:key,amount:plan.amount,status:"pending",external_reference:crypto.randomUUID(),metadata:{source:"monera_dashboard"}}).select("id,external_reference").single();
  if(error||!data){console.error("Billing order insert failed",error?.message);return reply({error:"Could not create billing order"},500)}
  order=data;
 }
 const nextDue=new Date(Date.now()+24*60*60*1000);
 const date=nextDue.toISOString().replace("T"," ").slice(0,19);
 const payload={
  billingTypes:["CREDIT_CARD"],chargeTypes:["RECURRENT"],minutesToExpire:1440,externalReference:order.external_reference,
  callback:{successUrl:"https://dashboardpersonal30.vercel.app/?billing=processing",cancelUrl:"https://dashboardpersonal30.vercel.app/?billing=canceled",expiredUrl:"https://dashboardpersonal30.vercel.app/?billing=expired"},
  items:[{name:"Monera Financy - "+plan.label,description:key==="monthly"?"Assinatura mensal do Monera Financy":"Assinatura anual do Monera Financy",quantity:1,value:plan.amount}],
  subscription:{cycle:plan.cycle,nextDueDate:date}
 };
 let response:Response;
 try{response=await fetch("https://api.asaas.com/v3/checkouts",{method:"POST",headers:{"access_token":asaas,"Content-Type":"application/json","Accept":"application/json","User-Agent":"MoneraFinancy/1.0"},body:JSON.stringify(payload)})}
 catch(e){console.error("Asaas network error",String(e));return reply({error:"Payment provider temporarily unavailable"},502)}
 const result=await response.json().catch(()=>({}));
 if(!response.ok){console.error("Asaas checkout error",response.status,JSON.stringify(result).slice(0,1000));return reply({error:"Asaas could not create checkout",providerStatus:response.status},502)}
 const checkoutId=typeof result.id==="string"?result.id:"";
 if(!checkoutId){console.error("Asaas response missing checkout id",JSON.stringify(result).slice(0,1000));return reply({error:"Unexpected checkout response"},502)}
 // Asaas returns the checkout ID; the payer URL is constructed from that ID.
 const checkoutUrl="https://asaas.com/checkoutSession/show?id="+encodeURIComponent(checkoutId);
 const {error:saveError}=await db.from("billing_orders").update({asaas_checkout_id:checkoutId,asaas_checkout_url:checkoutUrl,updated_at:new Date().toISOString(),metadata:{source:"monera_dashboard"}}).eq("id",order.id);
 if(saveError){console.error("Checkout reference persistence failed",saveError.message);return reply({error:"Checkout created but could not be linked. Contact support before retrying."},500)}
 return reply({checkoutUrl,checkoutId,plan:key,amount:plan.amount});
});