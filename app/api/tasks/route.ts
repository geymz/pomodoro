import { GET as dashboardGet } from "../dashboard/route";
import { NextResponse } from "next/server";

// Tasks are stored in the daily dashboard log.
export async function GET() {
    const res = await dashboardGet();
    if (!res.ok) return res;
    const data = await res.json();
    return NextResponse.json({ tasks: data.tasks || [] });
}