import { NextResponse } from "next/server";
import { connectMongoDB } from "@/lib/mongodb";
import User from "@/models/User";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import {resumeRoomFocus} from "@/lib/roomFocus";

export async function POST(req: Request) {
    try {
        const body=await req.json();
        if(typeof body?.email!=="string"||typeof body?.password!=="string"||!body.password)
            return NextResponse.json({message:"Invalid credentials."},{status:401});
        const original=body.email.trim(),email=original.toLowerCase(),password=body.password;
        if(!email||email.length>254)return NextResponse.json({message:"Invalid credentials."},{status:401});
        await connectMongoDB();

        // Kullanıcıyı bul
        let user = await User.findOne({email:original});
        if(!user && original!==email)user=await User.findOne({email});
        if(!user){
            const matches=await User.find({email}).collation({locale:"en",strength:2}).limit(2);
            if(matches.length>1)return NextResponse.json({message:"Use your original email spelling."},{status:401});
            user=matches[0]??null;
        }
        if (!user) {
            return NextResponse.json({ message: "Kullanıcı bulunamadı!" }, { status: 404 });
        }

        // Şifreler uyuşuyor mu?
        const passwordsMatch = await bcrypt.compare(password, user.password);
        if (!passwordsMatch) {
            return NextResponse.json({ message: "Hatalı şifre!" }, { status: 401 });
        }

        // Token üret
        await resumeRoomFocus(String(user._id),Date.now());
        const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET as string, { expiresIn: "7d" });

        const response = NextResponse.json({ message: "Giriş başarılı!" }, { status: 200 });
        response.cookies.set("token", token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            maxAge: 60 * 60 * 24 * 7,
            path: "/",
        });

        return response;
    } catch (error) {
        return NextResponse.json({ message: "Sunucu hatası" }, { status: 500 });
    }
}