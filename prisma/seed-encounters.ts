import { readFile } from "node:fs/promises"
import type { PrismaClient } from "@prisma/client"
import { uploadResource, assetUrl } from "@/modules/data/assets/asset-service"
import { createJourney } from "@/modules/data/journeys/journey-repository"
import { blankEvent } from "@/modules/data/journeys/recording-reducer"

export const travelers = [
  ["linxi", "林汐"],
  ["suhe", "苏禾"],
  ["zhoumo", "周墨"],
  ["chenyu", "陈屿"],
  ["jiangbai", "江白"],
].map(([id, name]) => ({
  id,
  name,
  email: id + "@periplus.local",
  role: "user",
}))
const lake = "public/ink/spot-westlake.webp",
  tea = "public/ink/spot-teahouse.webp"
type Stop = [string, number, number, string, string?]
const stories: {
  owner: string
  slug: string
  title: string
  date: string
  private?: boolean
  stops: Stop[]
}[] = [
  {
    owner: "linxi",
    slug: "westlake",
    title: "秋末西湖慢行",
    date: "2026-11-02",
    stops: [
      ["断桥残雪", 120.1518, 30.2588, "湖面起了一层薄雾，柳条贴在水上。", lake],
      [
        "孤山听雨茶室",
        120.1422,
        30.2486,
        "靠窗的位置正好对着山影，茶碗温手。",
        tea,
      ],
    ],
  },
  {
    owner: "linxi",
    slug: "qiandao",
    title: "千岛湖私密露营",
    date: "2026-10-18",
    private: true,
    stops: [["千岛湖", 119.042, 29.605, "周末独自开车进山。", "erhai-dawn"]],
  },
  {
    owner: "suhe",
    slug: "kyoto",
    title: "京都鸭川红叶纪",
    date: "2026-11-14",
    stops: [
      ["鸭川木桥晨雾", 135.771, 35.029, "白鹭从水雾里飞出来。", "kyoto-kamo"],
      ["岚山茶寮", 135.676, 35.012, "窗外全是红叶。", tea],
      ["宇治川", 135.81, 34.888, "走过桥的时候又下起小雨。"],
    ],
  },
  {
    owner: "suhe",
    slug: "jiuxi",
    title: "九溪烟树听雨录",
    date: "2026-11-21",
    stops: [
      [
        "九溪十八涧汀步",
        120.125,
        30.1755,
        "昨晚下过雨，溪水刚好没过石缝，两侧竹林深得发青。",
        "jiuxi-stream",
      ],
      [
        "理安寺茶坡",
        120.1155,
        30.1985,
        "沿着石阶折上山腰，找了张湿漉漉的木桌坐下歇脚。",
        "longjing-terrace",
      ],
      [
        "山腰旧茶屋",
        120.118,
        30.214,
        "听了一刻钟雨打屋檐，山谷雾气慢慢散开。",
        tea,
      ],
    ],
  },
  {
    owner: "zhoumo",
    slug: "suzhou",
    title: "平江路早茶与舟",
    date: "2026-11-09",
    stops: [
      [
        "大儒巷石拱桥",
        120.633,
        31.318,
        "六点半的河道还未苏醒。",
        "suzhou-canal",
      ],
      ["石湖", 120.586, 31.25, "午后转到湖边看船。"],
    ],
  },
  {
    owner: "zhoumo",
    slug: "beishan",
    title: "北山街梧桐与书店",
    date: "2026-11-29",
    stops: [
      [
        "北山街老书屋",
        120.1292,
        30.2588,
        "雨后的石板路贴满梧桐叶，旧黄墙里的书店亮着暖光。",
        "beishan-sycamore",
      ],
      ["葛岭石阶拐角", 120.1352, 30.2611, "抬头能看见宝俶塔尖。", lake],
      [
        "湖畔旧茶座",
        120.1412,
        30.2606,
        "在书店挑了本散文集，坐到天色暗下去。",
        tea,
      ],
    ],
  },
  {
    owner: "chenyu",
    slug: "erhai",
    title: "大理洱海环骑",
    date: "2026-10-27",
    stops: [
      [
        "才村老木栈道",
        100.194,
        25.785,
        "赶在云散之前看苍山倒影。",
        "erhai-dawn",
      ],
      ["双廊", 100.192, 25.963, "天快黑了，渔灯一盏盏亮起。"],
    ],
  },
  {
    owner: "chenyu",
    slug: "longjing",
    title: "龙井村午后烘焙",
    date: "2026-11-24",
    stops: [
      [
        "茶山石台",
        120.086,
        30.2315,
        "在茶田高处的石台喝完一整壶手冲。",
        "longjing-terrace",
      ],
      [
        "十里琅珰入口",
        120.1045,
        30.2205,
        "风从山脊吹下来，正好赶在日落前下山。",
      ],
    ],
  },
  {
    owner: "jiangbai",
    slug: "xixi",
    title: "西溪湿地的黄昏船",
    date: "2026-11-19",
    stops: [
      [
        "深潭口慢摇橹",
        120.058,
        30.2735,
        "傍晚风停了，木船擦过芦苇荡。",
        "suzhou-canal",
      ],
      ["西溪水阁", 120.077, 30.265, "最后一班船离开码头。"],
    ],
  },
  {
    owner: "jiangbai",
    slug: "private",
    title: "杭城私藏面馆清单",
    date: "2026-11-28",
    private: true,
    stops: [["老巷拌川", 120.155, 30.248, "仅自己可见。", tea]],
  },
]

export async function seedEncounters(db: PrismaClient) {
  for (const story of stories) {
    const { owner: userId, slug, title, date } = story
    const { name } = travelers.find((t) => t.id === userId)!
    const id = "j-" + userId + "-" + slug
    const context = { userId, role: "user" as const }
    const source = { userId, name, image: null },
      now = new Date().toISOString()
    const events = await Promise.all(
      story.stops.map(async ([place, lng, lat, body, photo], i) => {
        const day =
          (slug === "kyoto" || slug === "erhai") && i > 0
            ? slug === "kyoto"
              ? "2026-11-17"
              : "2026-10-28"
            : date
        const event = blankEvent(id + "-" + i, source, now, day)
        event.title = place
        event.body = body
        event.time = ["09:10", "12:05", "16:30"][i]
        event.location = {
          name: place,
          address: null,
          coordinates: { lng, lat, coordinateSystem: "WGS84" },
        }
        if (photo) {
          const bytes = await readFile(
            photo.endsWith(".webp") ? photo : "prisma/photos/" + photo + ".webp"
          )
          const { asset } = await uploadResource(context, {
            uploadId: event.id,
            mimeType: "image/webp",
            source: new Response(bytes).body!,
          })
          event.photos.push({
            source,
            canEdit: true,
            assetId: asset.id,
            url: assetUrl(asset.id),
            caption: place,
            location: null,
            isCover: true,
          })
        }
        return event
      })
    )
    await createJourney(context, {
      journey: {
        id,
        ownerId: userId,
        role: "OWNER",
        revision: 1,
        status: "ACTIVE",
        planBaselineRevision: null,
        visibility: story.private ? "PRIVATE" : "PUBLIC",
        title,
        description: "",
        events,
        createdAt: now,
        updatedAt: now,
      },
      operation: "seed",
      idempotencyKey: id,
      patch: [],
      inversePatch: [],
    })
  }
  const journeyId = "j-suhe-jiuxi"
  await db.journeyLike.createMany({
    data: ["zhoumo", "chenyu", "jiangbai"].map((userId) => ({
      journeyId,
      userId,
    })),
  })
  await db.journeyBookmark.create({ data: { journeyId, userId: "zhoumo" } })
  await db.journeyComment.create({
    data: {
      journeyId,
      userId: "zhoumo",
      body: "汀步那张能听见水声，下次雨天也按这条线走。",
    },
  })
}
