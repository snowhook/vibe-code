import { createFileRoute } from '@tanstack/react-router'
import { Section } from '@/components/common/FormSection'
import { PageHeader } from '@/components/common/PageHeader'

export const Route = createFileRoute('/disclaimer')({
  staticData: { title: '免责与使用说明' },
  component: DisclaimerPage,
})

function DisclaimerPage() {
  return (
    <>
      <PageHeader title="免责与使用说明" description="使用前请完整阅读" />

      <Section title="免责声明（必读）" className="@lg/section:grid-cols-1">
        <div className="space-y-2.5 rounded-[2px] bg-background p-4 text-xs leading-relaxed text-muted-foreground">
          <p>
            <strong className="text-foreground">1. 仅供学习与合法艺术创作：</strong>
            本平台（含图库、提示词库与生成台）仅供个人学习、人体结构研究、插画构图参考与技术交流使用。
            <strong className="text-foreground">严禁</strong>用于生成、制作、传播任何违法违规内容；
            <strong className="text-foreground">严禁</strong>未经他人明确授权上传真实人物照片进行换脸、深伪（Deepfake）合成等侵犯肖像权、隐私权、名誉权的行为。
          </p>
          <p>
            <strong className="text-foreground">2. NSFW（18+）内容：</strong>
            原生图库含部分成人向姿势与内衣穿搭参考，旨在服务绘画与动作设计练习。系统默认开启「安全模式 (SFW)」屏蔽上述分类，
            <strong className="text-rose-600 dark:text-rose-400">未满 18 周岁严禁关闭安全模式或访问相关内容</strong>。
          </p>
          <p>
            <strong className="text-foreground">3. 隐私与责任归属：</strong>
            本工作台为生成本地化工具：图片和标签数据仅存储在你自己的浏览器与自建的共享库（KV / 图片目录）中，API Key 仅保存在本地浏览器、请求直连你所配置的模型服务商。
            <strong className="text-foreground">因违规或不当使用产生的一切法律责任由使用者本人独立承担，与本项目及维护者无关。</strong>
          </p>
          <p>
            <strong className="text-foreground">4. AI 生成内容提示：</strong>
            生成结果由第三方模型输出，可能存在失真、权利瑕疵或与提示不符的情况；对外发布 AI 生成内容时请遵守当地法规（包括但不限于添加 AI 生成标识）。
          </p>
        </div>
      </Section>

      <Section title="素材来源说明" className="@lg/section:grid-cols-1">
        <div className="space-y-2 rounded-[2px] bg-background p-4 text-xs leading-relaxed text-muted-foreground">
          <p>· 姿势与现实服饰参考：源自 X 创作者 <a href="https://x.com/giaaibusi" target="_blank" rel="noopener noreferrer" className="underline hover:text-foreground">ギア (@giaaibusi)</a> 公开分享。</p>
          <p>· 二次元服装：来自 たき AI · CharaDB，仅收录元数据，图片从来源站点读取。</p>
          <p>· omilic 导入条目：收录自其站点，适用各自许可条件。</p>
          <p>· 「我的图库」与「表情库」：为你自行上传或导入的内容，由你自行对来源与版权负责。</p>
          <p>· <strong className="text-foreground">表情库版权与来源说明：</strong>表情参考图的来源在条目「来源」字段登记：填网站名的即从该公开素材站手动挑选下载（Pexels / Pixabay 默认免费可商用免署名；Unsplash 同上但禁未经改动的原图转售；Wikimedia Commons 逐图许可不同须逐张核对；KDEF 为标准情绪图库，需注册授权，仅限研究教学）；填「词库整理」的表示该条目<strong className="text-foreground">没有外部图源，是表情词库文字整理条目</strong>，图片由你后续自行上传，版权完全由你把控。表情库图片不在系统内做水印或用途标注，商用前请自行回到来源核对条款。</p>
          <p>· 各素材适用各自协议条件，如权利人死亡或要求下架，请联系素材原作者。</p>
        </div>
      </Section>

      <Section title="使用说明摘要" className="@lg/section:grid-cols-1">
        <div className="space-y-2 rounded-[2px] bg-background p-4 text-xs leading-relaxed text-muted-foreground">
          <p>1. 在「大模型API配置」选择服务商（豆包 / 千问 / MiniMax / GPT / Gemini / ComfyUI），或添加自定义模型；填写 Base URL 与 API Key。</p>
          <p>2. 在「三要素合成台」选择 人物 + 服饰 + 姿势（可从四库挑选或上传），调整提示词与参数后生成。</p>
          <p>3. 图库四页统一支持：分类标签检索、条目编辑（名称/标签/描述）、手动归档与删除；归档页支持按名称或描述搜相似照片。</p>
          <p>4. 「提示词库」内置常用静态/动态模板，可复制、编辑、收藏；「表情库」支持按结构批量导入。</p>
          <p>5. 详细操作流程见「免责与使用说明」旁的「使用指南」页。</p>
        </div>
      </Section>
    </>
  )
}
