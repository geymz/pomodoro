import mongoose, { Schema, models } from "mongoose";

const userSchema = new Schema(
    {
        username: { type: String, required: true },
        email: { type: String, required: true, unique: true }, // Registration canonicalizes email; preserve older login spelling.
        password: { type: String, required: true },
        focusLevel: { type: Number, default: 1 },
        totalFocusTime: { type: Number, default: 0 },
    },
    { timestamps: true }
);

const User = models.User || mongoose.model("User", userSchema);
export default User;