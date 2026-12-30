import mongoose, { Schema, models } from "mongoose";

const dailyLogSchema = new Schema(
    {
        userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
        dateString: { type: String, required: true }, // Örn: "2024-01-24"
        tasks: [
            {
                id: { type: Number },
                text: { type: String },
                pomodoros: { type: Number, default: 1 },
                targetMinutes: { type: Number, min: 1, max: 720 },
                completed: { type: Boolean, default: false }
            }
        ],
        scratchpad: { type: String, default: "" },
        canvasImage: { type: String, default: "" } // Tahtadaki çizimin veri hali
    },
    { timestamps: true }
);

const existing = models.DailyLog;
// Next development hot reload can preserve a compiled schema from before
// targetMinutes existed. Extend only this missing field, preserving records.
const taskPath = existing?.schema.path("tasks") as unknown as { schema?: Schema } | undefined;
if (taskPath?.schema && !taskPath.schema.path("targetMinutes")) {
    taskPath.schema.add({ targetMinutes: { type: Number, min: 1, max: 720 } });
}
const DailyLog = existing || mongoose.model("DailyLog", dailyLogSchema);
export default DailyLog;