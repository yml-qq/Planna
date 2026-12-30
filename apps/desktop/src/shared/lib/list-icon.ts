import {
  AudioLines,
  BookOpen,
  Briefcase,
  CalendarDays,
  Camera,
  CodeXml,
  Coffee,
  Compass,
  Dumbbell,
  FlaskConical,
  Folder,
  Globe,
  GraduationCap,
  Hash,
  Heart,
  House,
  Layers,
  Lightbulb,
  ListChecks,
  Package,
  Palette,
  Plane,
  Rocket,
  ShoppingCart,
  Star,
  Target,
  Trophy,
  Users,
  Wrench,
  Zap
} from '@lucide/vue'
import type { Component } from 'vue'

export interface ListIconOption {
  name: string
  label: string
  icon: Component
}

/** Icons a project list can carry. The name is stored in the list record. */
export const LIST_ICON_OPTIONS: readonly ListIconOption[] = [
  { name: 'briefcase', label: '工作', icon: Briefcase },
  { name: 'book-open', label: '学习', icon: BookOpen },
  { name: 'code', label: '开发', icon: CodeXml },
  { name: 'folder', label: '文件夹', icon: Folder },
  { name: 'graduation-cap', label: '课程', icon: GraduationCap },
  { name: 'heart', label: '生活', icon: Heart },
  { name: 'house', label: '家庭', icon: House },
  { name: 'lightbulb', label: '想法', icon: Lightbulb },
  { name: 'music', label: '音乐', icon: AudioLines },
  { name: 'plane', label: '出行', icon: Plane },
  { name: 'shopping-cart', label: '购物', icon: ShoppingCart },
  { name: 'star', label: '重点', icon: Star },
  { name: 'target', label: '目标', icon: Target },
  { name: 'users', label: '团队', icon: Users },
  { name: 'wrench', label: '事务', icon: Wrench },
  { name: 'calendar-days', label: '日程', icon: CalendarDays },
  { name: 'flask-conical', label: '实验', icon: FlaskConical },
  { name: 'palette', label: '设计', icon: Palette },
  { name: 'rocket', label: '发布', icon: Rocket },
  { name: 'coffee', label: '休息', icon: Coffee },
  { name: 'dumbbell', label: '运动', icon: Dumbbell },
  { name: 'camera', label: '影像', icon: Camera },
  { name: 'globe', label: '外部', icon: Globe },
  { name: 'layers', label: '分层', icon: Layers },
  { name: 'list-checks', label: '清单', icon: ListChecks },
  { name: 'package', label: '交付', icon: Package },
  { name: 'trophy', label: '成就', icon: Trophy },
  { name: 'compass', label: '方向', icon: Compass },
  { name: 'zap', label: '快速', icon: Zap }
]

const LIST_ICON_MAP: Record<string, Component> = Object.fromEntries(
  LIST_ICON_OPTIONS.map((option) => [option.name, option.icon])
)

export const LIST_ICON_NAMES: readonly string[] = LIST_ICON_OPTIONS.map(
  (option) => option.name
)

/** Unknown or empty icons fall back to #, matching lists created before icon support. */
export function listIconComponent(name: string | null | undefined): Component {
  return (name ? LIST_ICON_MAP[name] : undefined) ?? Hash
}

export function isListIconName(value: string): boolean {
  return LIST_ICON_NAMES.includes(value)
}
