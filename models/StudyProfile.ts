import mongoose, { Schema, models } from "mongoose";
const studyProfileSchema = new Schema({
  _id: { type: String, required: true },
  theme: { type: String, default: "sakura" },
  goal: { type: Number, default: 60 },
  dailyGoal: { type: Number, default: 120 },
  durations: { focus: {type:Number, default:25}, short:{type:Number,default:5}, long:{type:Number,default:15} },
  rooms: { type: [Schema.Types.Mixed], default: [] },
  cards: { type: [Schema.Types.Mixed], default: [] },
  sessions: { type: [Schema.Types.Mixed], default: [] },
  plantState:{type:Schema.Types.Mixed},plantBlooms:{type:[Schema.Types.Mixed],default:[]},plantFocusBoundary:{type:Number},
  roomSessions: {type:[Schema.Types.Mixed],default:[]}, roomFocusSecondsTotal:{type:Number}, roomRewardRevision:{type:Number}, focusIntervals:{type:[Schema.Types.Mixed],default:[]},
  timer: { type: Schema.Types.Mixed, default: null },
  timerRevision: { type: Number, default: 0 },
  focusSecondsTotal: {type:Number}, taskXp:{type:Number}, rewardedTaskKeys:{type:[String]}, taskRewardDaily:{type:Schema.Types.Mixed}
}, { timestamps: true });
export default models.StudyProfile || mongoose.model("StudyProfile", studyProfileSchema);
