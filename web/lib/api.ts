import type { Bot } from '../../shared/contracts/workspace.ts'
export type { Artifact, ReplySnapshot, Task, Chat, Desktop, Skill, Bot, DebugTrace, BotEvent, Workspace } from '../../shared/contracts/workspace.ts'
export class ApiError extends Error{status:number;constructor(message:string,status:number){super(message);this.status=status}}
export async function api<T>(path:string,body?:unknown):Promise<T>{
  const response=await fetch(path,{credentials:'same-origin',cache:'no-store',method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)})
  const data=await response.json()
  if(!response.ok)throw new ApiError(data.error||'Request failed',response.status)
  return data
}
export function status(bot:Bot){if(bot.desktop?.agentBusy)return 'Working';if(bot.paused)return 'Paused';if(bot.desktop?.status==='ready')return 'Ready';if(['starting','dispatch-unknown'].includes(bot.desktop?.status||''))return 'Starting';return 'Desktop off'}
