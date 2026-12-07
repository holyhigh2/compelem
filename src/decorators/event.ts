import { concat } from "myfx";
import { CompElem } from "../CompElem";
import { DefinitionCompEventMap } from "../constants";
import { _getSuper } from "../utils";

/**
 * 绑定非视图事件，如window/document等
 * @param eventName 事件名，含修饰参数。同视图模板中的事件名
 * @param eventTarget 事件绑定目标，默认this（只支持同步返回 Element/Window）
 */
export function event(eventName: string, eventTarget?: (comp: CompElem) => (Element | Window)) {
  return (target: any, name: string, _descriptor: PropertyDescriptor) => {
    if (!DefinitionCompEventMap.has(target.constructor)) {
      // 基类链上可能有 mixin / 跨文件基类（`_getSuper` 到顶返回 undefined），
      // 链尾不是 CompElem 时，拿返回值直接比较会死循环
      let mixinEvents: any[] = []
      let parentCtor = _getSuper(target.constructor)
      while (parentCtor && parentCtor !== CompElem) {
        mixinEvents = concat(mixinEvents, DefinitionCompEventMap.get(parentCtor) ?? [])
        parentCtor = _getSuper(parentCtor)
      }
      DefinitionCompEventMap.set(target.constructor, mixinEvents)
    }

    DefinitionCompEventMap.get(target.constructor)?.push({ name: eventName, targetFn: eventTarget, fnName: name })
  };
}