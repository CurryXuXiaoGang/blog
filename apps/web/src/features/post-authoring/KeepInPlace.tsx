/**
 * 正文框上方的内容变高变矮时，正在打字的作者眼里光标那一行不能跳（design D34）。
 * 只有类组件能在改动上屏之前量到原来的位置。
 */
import { Component, createRef, type ReactNode, type RefObject } from 'react'
import { hasRoom, releaseRoom, scrollPage } from './keepCaretLine'

type Props = {
  /** 要留在原处的输入框 */
  anchor: RefObject<HTMLElement | null>
  className: string | undefined
  children: ReactNode
}

export default class KeepInPlace extends Component<Props> {
  private box = createRef<HTMLDivElement>()
  /** 页面已经滚到头、补不回来时，用这么高的空白顶着 */
  private spare = 0

  private pad(height: number) {
    this.spare = height
    if (this.box.current) this.box.current.style.paddingBottom = height ? `${height}px` : ''
  }

  /** 作者离开输入框后收起空白；等这次点按做完，免得按钮在手指下面挪走 */
  private left = (event: FocusEvent) => {
    if (event.target !== this.props.anchor.current || (!this.spare && !hasRoom())) return
    const release = () => {
      document.removeEventListener('pointerup', release)
      document.removeEventListener('keyup', release)
      setTimeout(() => {
        if (document.activeElement === this.props.anchor.current) return
        this.pad(0)
        releaseRoom()
      })
    }
    document.addEventListener('pointerup', release)
    document.addEventListener('keyup', release)
  }

  componentDidMount() {
    document.addEventListener('focusout', this.left)
  }

  componentWillUnmount() {
    document.removeEventListener('focusout', this.left)
    releaseRoom()
  }

  getSnapshotBeforeUpdate(): number | null {
    return this.props.anchor.current?.getBoundingClientRect().top ?? null
  }

  componentDidUpdate(_: Props, __: object, before: number | null) {
    const input = this.props.anchor.current
    if (!input || before === null || document.activeElement !== input) return
    const moved = () => input.getBoundingClientRect().top - before
    // 先用掉之前垫的空白，再滚动页面
    if (this.spare && moved() > 0) this.pad(Math.max(0, this.spare - moved()))
    if (Math.abs(moved()) < 0.5) return
    scrollPage(moved())
    if (moved() < -0.5) this.pad(this.spare - moved())
  }

  render() {
    return (
      <div ref={this.box} className={this.props.className}>
        {this.props.children}
      </div>
    )
  }
}
