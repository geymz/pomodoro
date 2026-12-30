import {getActiveUserId} from "@/lib/accountAuth";
import {redirect} from "next/navigation";
import Dashboard from "@/components/AnimedoroDashboard";
import {getInitialTheme} from "@/lib/initialTheme";
export const dynamic="force-dynamic";
export default async function Page({searchParams}:{searchParams:Promise<{roomInvite?:string|string[]}>}){
 const accountId=await getActiveUserId();if(!accountId){const invite=(await searchParams).roomInvite;redirect(typeof invite==="string"&&/^[a-f0-9]{64}$/.test(invite)?"/login?roomInvite="+invite:"/login");}
 const initialTheme=await getInitialTheme();
 return <Dashboard initialTheme={initialTheme} accountId={accountId}/>;
}
