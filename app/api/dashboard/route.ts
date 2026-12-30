import {getActiveUserId} from "@/lib/accountAuth";
import { NextResponse } from "next/server";
import { connectMongoDB } from "@/lib/mongodb";
import DailyLog from "@/models/DailyLog";
import { rewardCompletedTasks } from "@/lib/rewards";

// 1. BURAYI ASYNC YAPTIK VE AWAIT EKLENDİ
const getUserIdFromToken=getActiveUserId;
const getTodayString = () => new Date().toISOString().split("T")[0];

export async function GET() {
    // 2. FONKSİYON ASYNC OLDUĞU İÇİN BURADA DA AWAIT KULLANIYORUZ
    const userId = await getUserIdFromToken();
    if (!userId) return NextResponse.json({ message: "Yetkisiz" }, { status: 401 });

    await connectMongoDB();
    const today = getTodayString();

    let log = await DailyLog.findOne({ userId, dateString: today });

    if (!log) {
        log = await DailyLog.create({ userId, dateString: today, tasks: [], scratchpad: "", canvasImage: "" });
    }

    return NextResponse.json(log, { status: 200 });
}

export async function POST(req: Request) {
    // 3. BURADA DA AWAIT KULLANIYORUZ
    const userId = await getUserIdFromToken();
    if (!userId) return NextResponse.json({ message: "Yetkisiz" }, { status: 401 });

    try {
        const body = await req.json();
        await connectMongoDB();
        const today = getTodayString();

        const updateData: any = {};
        if (body.tasks !== undefined) updateData.tasks = body.tasks;
        if (body.scratchpad !== undefined) updateData.scratchpad = body.scratchpad;
        if (body.canvasImage !== undefined) updateData.canvasImage = body.canvasImage;

        const updatedLog = await DailyLog.findOneAndUpdate(
            { userId, dateString: today },
            { $set: updateData },
            { new: true, upsert: true }
        );

        if(body.tasks!==undefined&&updatedLog)await rewardCompletedTasks(userId,today,updatedLog.tasks);
        return NextResponse.json(updatedLog, { status: 200 });
    } catch (error) {
        console.error("Dashboard API POST Hatası:", error);
        return NextResponse.json({ message: "Sunucu hatası" }, { status: 500 });
    }
}