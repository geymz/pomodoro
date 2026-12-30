export const themes = [
  { id: "sakura", name: "Sakura", icon: "🌸", plant: "Cherry blossom", colors: ["#ffd1dc","#e1e1f5","#b5e5eb"], ink: "#78555e", muted: "#5c5d6e", accent: "#ffd1dc" },
  { id: "forest", name: "Enchanted Forest", icon: "🌿", plant: "Fern", colors: ["#cce8c4","#dcebd1","#acd8c9"], ink: "#315b42", muted: "#416650", accent: "#a8d3ad" },
  { id: "ocean", name: "Ocean Dreams", icon: "🪸", plant: "Coral", colors: ["#a8e0ee","#d1edf4","#b6c9ed"], ink: "#275969", muted: "#36596e", accent: "#a2d9e7" },
  { id: "space", name: "Cosmic Garden", icon: "🪐", plant: "Starflower", colors: ["#a9a9d9","#d5c8ed","#b4b9e3"], ink: "#49426e", muted: "#524b73", accent: "#c6b9eb" },
  { id: "sunset", name: "Golden Hour", icon: "🌻", plant: "Sunflower", colors: ["#ffcf9e","#ffe4bd","#f1bbcf"], ink: "#80552e", muted: "#70543d", accent: "#ffcf94" },
  { id: "lavender", name: "Lavender Fields", icon: "🪻", plant: "Lavender", colors: ["#dbc8fa","#eedcf4","#c7d8f6"], ink: "#63507b", muted: "#63577b", accent: "#d9c4f4" },
  { id: "winter", name: "Snowy Village", icon: "🌲", plant: "Snow pine", colors: ["#d5ebf9","#f3f6ff","#c4d9eb"], ink: "#3f6379", muted: "#4d6274", accent: "#c3e3f5" },
  { id: "matcha", name: "Matcha Cafe", icon: "🍵", plant: "Tea sprout", colors: ["#d2dfb5","#f6edd6","#b6d6b6"], ink: "#53613a", muted: "#616347", accent: "#cbdca5" },
  { id: "rain", name: "Rainy Library", icon: "🍄", plant: "Mushroom", colors: ["#ced8de","#e6e2d9","#b8c8cf"], ink: "#48575e", muted: "#526169", accent: "#bdcfd9" },
  { id: "peach", name: "Peach Studio", icon: "🌷", plant: "Tulip", colors: ["#ffd9c7","#ffe8df","#f2c9d8"], ink: "#87584f", muted: "#765c5d", accent: "#ffc8b6" },
  { id: "mint", name: "Mint Meadow", icon: "🍀", plant: "Clover", colors: ["#c5f0dd","#e7f7ed","#b9dfe7"], ink: "#386f5a", muted: "#4f6a61", accent: "#b0e1c5" },
  { id: "autumn", name: "Autumn Cottage", icon: "🍁", plant: "Maple", colors: ["#e9bb9c","#f9e2bd","#d9b4a4"], ink: "#80513d", muted: "#70584d", accent: "#efc29e" },
] as const;
export type Theme = typeof themes[number];
export const getTheme = (id: string) => themes.find(t => t.id === id) || themes[0];
export type Session = { id: string; date: string; minutes: number; theme: string; roomId: string; taskId?: string; seconds?: number; completed?: boolean; source?: "room" | "plant"; plantSeconds?:number };
export type Room = { id: string; name: string; notes: string; tasks: { id: string; text: string; done: boolean }[] };
export type Card = { id: string; question: string; answer: string; roomId: string; level: number; due: string };
export type Study = { theme: string; goal: number; dailyGoal?: number; durations: { focus: number; short: number; long: number }; rooms: Room[]; cards: Card[]; sessions: Session[]; rewards?: Rewards };
export const initialStudy: Study = { theme: "sakura", goal: 60, dailyGoal:120, durations: { focus: 25, short: 5, long: 15 }, rooms: [], cards: [], sessions: [] };
export const dayKey = (date = new Date()) => [date.getFullYear(), String(date.getMonth()+1).padStart(2,"0"), String(date.getDate()).padStart(2,"0")].join("-");
export const newId = () => globalThis.crypto.randomUUID();

export type TimerMode="Focus"|"Short Break"|"Long Break";
export type AccountTimer={id:string;mode:TimerMode;durationSeconds:number;remainingSeconds:number;status:"running"|"paused"|"complete";endsAt:number|null;theme:string;roomId:string;taskId:string;taskLabel:string;targetMinutes:number|null;date:string};
export type RoomGrowth={key:string;roomId:string;phase:"focus"|"break"|"complete";workedSeconds:number;durationSeconds:number;activeUntil:number|null;serverTime:number};
export type PlantGrowth={theme:string;workedSeconds:number;durationSeconds:number;activeUntil:number|null;serverTime:number;bloomed?:boolean;lastBloomAt?:number};
export type TimerSnapshot={timer:AccountTimer|null;revision:number;serverTime:number;roomFocusTodaySeconds?:number;roomFocusActiveUntil?:number|null;roomRewardRevision?:number;roomGrowth?:RoomGrowth|null;plantGrowth?:PlantGrowth;plantRevision?:number};

export const sessionSeconds=(s:Session)=>s.seconds ?? Math.round(s.minutes*60);
export const isBloom=(s:Session)=>s.completed!==false;
// Every real minute adds 1 XP; daily tasks earn a small capped bonus.
export const themeXP=[0,25,70,135,220,330,460,610,790,1000,1250,1550] as const;
export type Rewards={xp:number;focusSeconds:number;taskXp:number;celebratedLevel?:number};
export const themeRequirement=(id:string)=>{const index=themes.findIndex(t=>t.id===id);return index<0?Infinity:themeXP[index];};
export const themeIsUnlocked=(id:string,xp:number)=>themeRequirement(id)<=xp;
export const rewardLevel=(xp:number)=>themeXP.filter(n=>n<=xp).length;
export function rewardProgress(xp:number){
 const level=rewardLevel(xp);const base=themeXP[level-1]??0;const next=themeXP[level]??null;
 return {level,nextTheme:themes[level]??null,remaining:next===null?0:Math.max(0,next-xp),percent:next===null?100:Math.max(0,Math.min(100,(xp-base)/(next-base)*100))};
}
