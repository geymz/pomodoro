import {getActiveUserId} from "@/lib/accountAuth";
import { NextResponse } from "next/server";
import { connectMongoDB } from "@/lib/mongodb";
import DailyLog from "@/models/DailyLog";

const getUserIdFromToken=getActiveUserId;
export async function GET() {
    const userId = await getUserIdFromToken();
    if (!userId) return NextResponse.json({ message: "Yetkisiz" }, { status: 401 });

    await connectMongoDB();

    try {
        // Kullanıcının tüm geçmiş günlüklerini tarihe göre azalan (en yeni en üstte) şekilde çekiyoruz
        const logs = await DailyLog.find({ userId }).sort({ dateString: -1 });
        return NextResponse.json(logs, { status: 200 });
    } catch (error) {
        console.error("History API Hatası:", error);
        return NextResponse.json({ message: "Sunucu hatası" }, { status: 500 });
    }
}