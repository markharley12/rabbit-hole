// "Go deeper from here", at the end of a lesson: the first message of a new-course chat, which says
// which lesson he has just done and where he wants to go from it. It is sent as his own words, and
// he sees it in the chat. The session knows every course by the ids in it (docs/agents/new-course.md).

import type { Course } from '../lesson/types.ts'

export interface From {
  course: Course
  lessonId: string
}

export const lessonTitle = ({ course, lessonId }: From) => course.lessons.find((l) => l.id === lessonId)?.title ?? lessonId

export const WAYS_ON = [
  { label: 'One level further down', ask: 'I want to go one level further down: how the things this lesson took as given work underneath.' },
  { label: 'The groundwork under it', ask: 'I want the groundwork first: what this lesson rests on, so that it feels solid.' },
  { label: 'What it leads to', ask: 'I want to go on from it: what this makes it possible to understand next.' },
]

export const deeperMessage = (from: From, ask: string) =>
  `I have just done the lesson “${lessonTitle(from)}” in the course “${from.course.title}” (${from.course.id}/${from.lessonId}). ${ask}`
