import {useEffect,useRef,useState} from 'react'
import type {RefObject} from 'react'
import {useQueryClient} from '@tanstack/react-query'
import type {Bot,Chat} from './api'
import {usePrivateSession} from '../components/private-session'
import {visibleUnreadMessage} from './conversation-messages'

export function useChatReadPosition(bot:Bot,messages:Chat[],viewport:RefObject<HTMLDivElement|null>,readable:boolean){
 const {scope}=usePrivateSession(),client=useQueryClient(),attempted=useRef(''),pending=useRef(false)
 const entryUnread=useRef(!!bot.sidebar?.unread),positioned=useRef(false)
 // Conversation is keyed by bot ID. Keep the entry boundary for this visit:
 // read acknowledgements and live replies must not insert/remove layout above the reader.
 const [divider]=useState(()=>bot.sidebar?.unread?visibleUnreadMessage(bot.chats,messages,bot.sidebar?.unreadFromId):undefined)
 const [autoScroll,setAutoScroll]=useState(!entryUnread.current)
 useEffect(()=>{
  const root=viewport.current;if(!root||!entryUnread.current||positioned.current||!divider)return
  const frame=requestAnimationFrame(()=>{
   const target=Array.from(root.querySelectorAll<HTMLElement>('[data-chat-id]')).find(e=>e.dataset.chatId===divider)
   if(target){root.scrollTop+=target.getBoundingClientRect().top-root.getBoundingClientRect().top-16;positioned.current=true}
  });return()=>cancelAnimationFrame(frame)
 },[divider,viewport])
 useEffect(()=>{
  const root=viewport.current;if(!root||!readable||!bot.sidebar?.unread)return
  let timer:ReturnType<typeof setTimeout>|undefined,closed=false
  const check=()=>{
   if(closed||pending.current||document.visibilityState!=='visible'||!document.hasFocus())return
   if(root.scrollHeight-root.clientHeight-root.scrollTop<32)setAutoScroll(true)
   const bounds=root.getBoundingClientRect(),saved=new Set(bot.chats.map(m=>m.id))
   let visible:string|undefined
   for(const element of root.querySelectorAll<HTMLElement>('[data-chat-id]')){
    const id=element.dataset.chatId,rect=element.getBoundingClientRect()
    // Reaching the bottom of a long message counts as viewing it. The fade is excluded.
    if(id&&saved.has(id)&&rect.bottom>bounds.top+8&&rect.bottom<=bounds.bottom-18&&rect.right>bounds.left&&rect.left<bounds.right)visible=id
   }
   if(!visible||visible===attempted.current)return
   const index=bot.chats.findIndex(m=>m.id===visible),unreadIndex=bot.chats.findIndex(m=>m.id===bot.sidebar?.unreadFromId)
   if(index<unreadIndex)return
   attempted.current=visible;pending.current=true
   void scope.json(`/api/bots/${encodeURIComponent(bot.id)}/sidebar`,{readThroughId:visible}).then(()=>{scope.assertActive();return client.invalidateQueries({queryKey:['workspace']})}).catch(()=>{/* Leave the dot intact if the acknowledgement could not be confirmed. */}).finally(()=>{pending.current=false})
  }
  const schedule=()=>{clearTimeout(timer);timer=setTimeout(check,450)}
  root.addEventListener('scroll',schedule,{passive:true});window.addEventListener('resize',schedule);window.addEventListener('focus',schedule);document.addEventListener('visibilitychange',schedule);schedule()
  return()=>{closed=true;clearTimeout(timer);root.removeEventListener('scroll',schedule);window.removeEventListener('resize',schedule);window.removeEventListener('focus',schedule);document.removeEventListener('visibilitychange',schedule)}
 },[bot.chats,bot.id,bot.sidebar?.unread,bot.sidebar?.unreadFromId,readable,client,scope,viewport])
 return {divider,autoScroll}
}
