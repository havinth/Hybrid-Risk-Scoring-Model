import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { config } from "../config.js";

export async function hashPassword(password) {
  const saltRounds = 12;
  return bcrypt.hash(password, saltRounds);
}

export async function verifyPassword(password, hash) {
  return bcrypt.compare(password, hash);
}

export function signJwt(payload) {
  return jwt.sign(payload, config.jwtSecret, { expiresIn: "12h" });
}

export function verifyJwt(token) {
  return jwt.verify(token, config.jwtSecret);
}
