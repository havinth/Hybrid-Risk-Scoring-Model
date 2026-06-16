import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Lock, Mail, Shield, User } from "lucide-react";
import { useAuth } from "../auth";

export default function Register() {
  const { register } = useAuth();
  const nav = useNavigate();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("analyst");
  const [err, setErr] = useState("");

  async function onSubmit(e) {
    e.preventDefault();
    setErr("");
    try {
      await register({ name, email, password, role });
      nav("/app");
    } catch (e2) {
      setErr(e2?.response?.data?.error || "Registration failed");
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#080B0F] px-4 py-10">
      <div className="absolute inset-x-0 top-0 h-16 border-b border-white/10 bg-[#080B0F]" />
      <div className="relative w-full max-w-[440px] rounded-lg border border-white/10 bg-[#111820] p-8 shadow-[0_18px_48px_rgba(0,0,0,0.2)]">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-lg border border-red-400/60 bg-red-400/10 text-red-200">
            <Shield className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-3xl font-semibold text-white">Create Account</h2>
          <p className="mt-2 text-sm text-slate-400">Join the risk assessment platform</p>
        </div>

        <form onSubmit={onSubmit} className="mt-8 space-y-5">
          {err ? (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">
              {err}
            </div>
          ) : null}

          <div>
            <label className="text-xs font-medium text-slate-300">Name</label>
            <div className="mt-2 flex items-center gap-2 rounded-lg border border-white/10 bg-[#080B0F] px-3 py-2.5 text-sm text-slate-200 ring-1 ring-transparent focus-within:border-red-500/70">
              <User className="h-4 w-4 text-red-300" />
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
                className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-slate-300">Email</label>
            <div className="mt-2 flex items-center gap-2 rounded-lg border border-white/10 bg-[#080B0F] px-3 py-2.5 text-sm text-slate-200 ring-1 ring-transparent focus-within:border-red-500/70">
              <Mail className="h-4 w-4 text-red-300" />
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="your@email.com"
                className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-slate-300">Password</label>
            <div className="mt-2 flex items-center gap-2 rounded-lg border border-white/10 bg-[#080B0F] px-3 py-2.5 text-sm text-slate-200 ring-1 ring-transparent focus-within:border-red-500/70">
              <Lock className="h-4 w-4 text-red-300" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
            </div>
            <div className="mt-1 text-xs text-slate-500">Minimum 8 characters.</div>
          </div>

          <div>
            <label className="text-xs font-medium text-slate-300">Confirm Password</label>
            <div className="mt-2 flex items-center gap-2 rounded-lg border border-white/10 bg-[#080B0F] px-3 py-2.5 text-sm text-slate-200 ring-1 ring-transparent focus-within:border-red-500/70">
              <Lock className="h-4 w-4 text-red-300" />
              <input
                type="password"
                placeholder="••••••••"
                className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-slate-300">Role</label>
            <div className="mt-2">
              <select
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="theme-select h-10 w-full px-3 text-sm"
              >
                <option value="analyst">analyst</option>
                <option value="admin">admin</option>
              </select>
            </div>
          </div>

          <button className="w-full rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-red-500 active:scale-[0.99]">
            Register
          </button>

          <div className="text-center text-xs text-slate-400">
            Already have an account?{" "}
            <Link to="/login" className="text-red-300 hover:underline">
              Login here
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}
