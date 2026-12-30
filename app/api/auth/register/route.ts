import { NextResponse } from "next/server";
import { connectMongoDB } from "@/lib/mongodb";
import User from "@/models/User";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

export async function POST(req: Request) {
    try {
        const body = await req.json();
        if(typeof body?.username!=="string"||!body.username.trim()||body.username.trim().length>48||typeof body?.email!=="string"||typeof body?.password!=="string"||!body.password)
            return NextResponse.json({message:"Please enter a valid username, email and password."},{status:400});
        const username=body.username.trim(),email=body.email.trim().toLowerCase(),password=body.password;
        if(email.length>254||!/^([^\s@]+)@([^\s@]+\.[^\s@]+)$/.test(email))
            return NextResponse.json({message:"Enter a valid email address."},{status:400});
        await connectMongoDB();

        // Kullanıcı zaten var mı?
        const existingUser = await User.findOne({ email }).collation({locale:"en",strength:2});
        if (existingUser) {
            return NextResponse.json({ message: "Bu email zaten kayıtlı!" }, { status: 400 });
        }

        // Şifreyi şifrele (Hash)
        const hashedPassword = await bcrypt.hash(password, 10);

        // Yeni kullanıcıyı oluştur
        const newUser = await User.create({
            username,
            email,
            password: hashedPassword,
        });

        // Token üret
        const token = jwt.sign({ id: newUser._id }, process.env.JWT_SECRET as string, { expiresIn: "7d" });

        // Cevabı hazırla ve Cookie'ye token'ı çak (Güvenli bir şekilde)
        const response = NextResponse.json({ message: "Kayıt başarılı!" }, { status: 201 });
        response.cookies.set("token", token, {
            httpOnly: true, // Javascript ile çalınmasını engeller
            secure: process.env.NODE_ENV === "production",
            maxAge: 60 * 60 * 24 * 7, // 7 Gün
            path: "/",
        });

        return response;
    } catch (error) {
        if((error as {code?:number})?.code===11000)return NextResponse.json({message:"Bu email zaten kayitli!"},{status:409});
        return NextResponse.json({ message: "Sunucu hatası" }, { status: 500 });
    }
}