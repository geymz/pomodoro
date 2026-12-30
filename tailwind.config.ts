import type { Config } from "tailwindcss";

const config: Config = {
    content: [
        "./pages/**/*.{js,ts,jsx,tsx,mdx}",
        "./components/**/*.{js,ts,jsx,tsx,mdx}",
        "./app/**/*.{js,ts,jsx,tsx,mdx}",
    ],
    theme: {
        extend: {
            colors: {
                surface: {
                    DEFAULT: '#f5faff',
                    dim: '#d3dbe2',
                    container: '#e7eff6',
                },
                primary: {
                    DEFAULT: '#78555e',
                    container: '#ffd1dc',
                },
                secondary: {
                    DEFAULT: '#5c5d6e',
                    container: '#e1e1f5',
                },
                tertiary: '#37656b',
            },
            fontFamily: {
                // Tailwind font-pacifico ve font-jakarta class'larını buradan tanıyacak
                pacifico: ['var(--font-pacifico)', 'cursive'],
                jakarta: ['var(--font-jakarta)', 'sans-serif'],
            },
            borderRadius: {
                'xl': '1.5rem',
            }
        },
    },
    plugins: [],
};

export default config;