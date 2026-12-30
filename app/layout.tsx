import type { Metadata } from "next";
import { Pacifico, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import {getInitialTheme} from "@/lib/initialTheme";
import {getTheme} from "@/lib/study";
import {LanguageProvider} from "@/components/LanguageProvider";
import {cookies} from "next/headers";

// Fontları tanımla ve CSS değişkeni olarak ayarla
const pacifico = Pacifico({
    weight: '400',
    subsets: ['latin'],
    variable: '--font-pacifico'
});

const jakarta = Plus_Jakarta_Sans({
    subsets: ['latin'],
    variable: '--font-jakarta'
});

export const metadata: Metadata = {
    title: "Bloomora",
    description: "Find your focus. Let your world bloom.",
    icons: { icon: "/bloomora-icon.svg" },
};

export default async function RootLayout({
                                       children,
                                   }: Readonly<{
    children: React.ReactNode;
}>) {
    const palette=getTheme(await getInitialTheme());
    const initialLanguage=(await cookies()).get("bloomora_language")?.value==="tr"?"tr":"en";
    return (
        <html lang={initialLanguage} suppressHydrationWarning>
        {/* Font değişkenlerini body'ye Tailwind class'ı olarak veriyoruz */}
        <body style={{backgroundColor:palette.colors[0],backgroundImage:`linear-gradient(135deg, ${palette.colors.join(", ")})`}} className={`${pacifico.variable} ${jakarta.variable} font-jakarta antialiased`} suppressHydrationWarning>
        <LanguageProvider initialLanguage={initialLanguage}>{children}</LanguageProvider>
        </body>
        </html>
    );
}