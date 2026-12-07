// 命令式资源：source 变空时 load() 不能挂到「还在飞的那次请求」上
import { createResource, signal } from 'compelem'

;(window as any).__resApi = { createResource, signal }
;(window as any).__ready = true
