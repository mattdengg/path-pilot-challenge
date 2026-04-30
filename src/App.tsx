import { FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {CourseCell, JobCell} from "./cells";

type MessageType =
  | 'USER'
  | 'ASSISTANT'
  | 'ASSISSTANT'
  | 'CHATBOT'
  | 'FUNCTION_CALL'
  | 'FUNCTION_RETURN'
  | 'ERROR'

interface NormalizedJob {
  title: string
  company: string
  location: string
  companyLogo?: string
  fitScore?: string
  skills?: string[]
  url?: string
}

interface NormalizedCourse {
  title: string
  provider: string
  level: string
  image?: string
  rating?: string
  price?: string
  url?: string
}

type CardType = 'jobs' | 'courses'

interface CardData {
  type: CardType
  items: NormalizedJob[] | NormalizedCourse[]
}

interface ChatMessage {
  id: string
  type: MessageType
  content: string
  cards?: CardData
}

interface SessionInfoChunk {
  type: 'SESSION_INFO'
  session_id?: string
}

interface StreamChunk {
  type?: string
  content?: string
  fragment?: boolean | string
  i?: number
  end_of_content?: boolean
  message?: string
  messages?: Array<{ type?: string; content?: string }>
  fncalls?: Array<{
    function_name?: string
    function_arguments?: string
    _action_label?: string
  }>
}

const DEFAULT_CHAT_MODEL = { type: 'google', model: 'gemini-2.5-flash' }
const DEFAULT_SUGG_MODEL = { type: 'fireworks', model: 'mixtral-8x22b-instruct' }

function toStr(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return undefined
}

function toStrArray(value: unknown): string[] | undefined {
  if (Array.isArray(value)) {
    const result = value
        .map((v) => (typeof v === 'string' ? v.trim() : null))
        .filter((v): v is string => v !== null && v.length > 0)
    return result.length > 0 ? result : undefined
  }
  if (typeof value === 'string' && value.trim()) {
    return value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
  }
  return undefined
}

function formatSalary(raw: Record<string, unknown>): string | undefined {
  const low = raw.salary_range_low
  const high = raw.salary_range_high
  const unit = toStr(raw.salary_unit)
  if (low == null && high == null) return undefined
  const fmt = (n: unknown) =>
      typeof n === 'number' ? `$${n.toLocaleString()}` : null
  const parts = [fmt(low), fmt(high)].filter((v): v is string => v !== null).join(' – ')
  if (!parts) return undefined
  return unit ? `${parts} / ${unit}` : parts
}

function normalizeJob(raw: unknown): NormalizedJob | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Record<string, unknown>

  const title =
      toStr(r.title) ??
      toStr(r.job_title) ??
      toStr(r.position) ??
      toStr(r.name) ??
      toStr(r.role)

  const company =
      toStr(r.company) ??
      toStr(r.company_name) ??
      toStr(r.employer) ??
      toStr(r.organization)

  if (!title || !company) return null

  const location =
      toStr(r.location) ??
      toStr(r.city) ??
      toStr(r.place) ??
      'Unknown location'

  const companyLogo =
      toStr(r.companyLogo) ??
      toStr(r.company_logo) ??
      toStr(r.logo) ??
      toStr(r.logo_url) ??
      toStr(r.employer_logo)

  const fitScore =
      toStr(r.fitScore) ??
      toStr(r.fit_score) ??
      toStr(r.score) ??
      toStr(r.match_score) ??
      formatSalary(r)

  const skills =
      toStrArray(r.skills) ??
      toStrArray(r.required_skills) ??
      toStrArray(r.tags) ??
      toStrArray(r.tech_stack)
      toStrArray(r.emeployment_type)

  const url =
      toStr(r.url) ??
      toStr(r.job_url) ??
      toStr(r.apply_url) ??
      toStr(r.link) ??
      toStr(r.application_url)

  return { title, company, location, companyLogo, fitScore, skills, url }
}

function normalizeCourse(raw: unknown): NormalizedCourse | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Record<string, unknown>

  const title =
      toStr(r.title) ??
      toStr(r.course_title) ??
      toStr(r.name) ??
      toStr(r.course_name)

  const provider =
      toStr(r.provider) ??
      toStr(r.platform) ??
      toStr(r.source) ??
      toStr(r.institution) ??
      toStr(r.school)

  if (!title || !provider) return null

  const level =
      toStr(r.level) ??
      toStr(r.difficulty) ??
      toStr(r.difficulty_level) ??
      toStr(r.skill_level) ??
      'Unknown level'

  const image =
      toStr(r.image) ??
      toStr(r.image_url) ??
      toStr(r.thumbnail) ??
      toStr(r.cover_image)

  const rating =
      toStr(r.rating) ??
      toStr(r.score) ??
      toStr(r.stars) ??
      toStr(r.average_rating)

  const price =
      toStr(r.price) ??
      toStr(r.cost) ??
      toStr(r.fee) ??
      toStr(r.amount)

  const url =
      toStr(r.url) ??
      toStr(r.course_url) ??
      toStr(r.link) ??
      toStr(r.enroll_url)

  return { title, provider, level, image, rating, price, url }
}

function extractCardData(parsed: unknown): CardData | null {
  if (parsed === null || parsed === undefined) return null

  if (Array.isArray(parsed)) {
    return extractDataFromArray(parsed)
  }

  if (typeof parsed !== 'object') {
    return null
  }
  const r = parsed as Record<string, unknown>
  const direct = extractFromObj(r)
  if (direct) return direct

  if (typeof r.content === 'string') {
    try {
      const inner = JSON.parse(r.content)
      if (Array.isArray(inner)) {
        const result = extractDataFromArray(inner)
        if (result) return result
      } else if (typeof inner === 'object' && inner !== null) {
        const result = extractFromObj(inner as Record<string, unknown>)
        if (result) return result
      }
    } catch {

    }
  }

  for (const key of ['data', 'result', 'results', 'payload', 'response']) {
    const nested = r[key]
    if (Array.isArray(nested)) {
      const result = extractDataFromArray(nested)
      if (result) return result
    } else if (typeof nested === 'object' && nested !== null) {
      const result = extractFromObj(nested as Record<string, unknown>)
      if (result) return result
    }
  }

  if (Array.isArray(r.fncalls) && r.fncalls.length > 0) {
    const fn = r.fncalls[0] as Record<string, unknown>
    const fnName = toStr(fn.function_name) ?? ''
    const isJobFn = /job|position|career|vacancy/i.test(fnName)
    const isCourseFn = /course|learn|training|education/i.test(fnName)

    if (isJobFn || isCourseFn) {
      const args = fn.function_arguments
      if (typeof args === 'string') {
        try {
          const parsed = JSON.parse(args)
          if (Array.isArray(parsed)) {
            const result = extractDataFromArray(parsed)
            if (result) return result
          } else if (typeof parsed === 'object' && parsed !== null) {
            const result = extractFromObj(parsed as Record<string, unknown>)
            if (result) return result
          }
        } catch {

        }
      }
    }
  }
  return null
}

function extractDataFromArray(arr: unknown[]): CardData | null {
  if (arr.length === 0) return null
  if (typeof arr[0] === 'object' || arr[0] === null) return null
  const f = arr[0] as Record<string, unknown>

  if (looksLikeCourse(f)) {
    const normalized = arr.map(normalizeCourse).filter((c): c is NormalizedCourse => c !== null)
    if (normalized.length > 0) return { type: 'courses', items: normalized}
  }

  if (looksLikeJob(f)) {
    const normalized = arr.map(normalizeJob).filter((j): j is NormalizedJob => j !== null)
    if (normalized.length > 0) return { type: 'jobs', items: normalized}
  }
  return null
}

function extractFromObj(r: Record<string, unknown>): CardData | null {
  for (const key of ['jobs' , 'job_listings', 'job_results', 'positions', 'vacancies']) {
    const candidate = r[key]
    if (Array.isArray(candidate) && candidate.length > 0) {
      const normalized = candidate.map(normalizeJob).filter((j): j is NormalizedJob => j !== null)
      if (normalized.length > 0) return { type: 'jobs', items: normalized }
    }
  }

  for (const key of ['courses', 'course_listings', 'course_results', 'classes']) {
    const candidate = r[key]
    if (Array.isArray(candidate) && candidate.length > 0) {
      const normalized = candidate.map(normalizeCourse).filter((c): c is NormalizedCourse => c !== null)
      if (normalized.length > 0) return { type: 'courses', items: normalized }
    }
  }

  for (const key of ['result', 'items', 'data']) {
    const candidate = r[key]
    if (Array.isArray(candidate) && candidate.length > 0) {
      const result = extractDataFromArray(candidate)
      if (result) return result
    }
  }

  return null
}


function looksLikeJob(r: Record<string, unknown>): boolean {
  const jobKeys = ['job_title', 'position', 'employer', 'company', 'vacancy', 'apply_url', 'job_url', 'fit_score', 'employment_type', 'salary_range_low']
  return jobKeys.some((k) => k in r)
}

function looksLikeCourse(r: Record<string, unknown>): boolean {
  const courseKeys = ['provider', 'platform', 'course_title', 'difficulty', 'enroll_url', 'skill_level', 'institution']
  return courseKeys.some((k) => k in r)
}

function messageTypeFromChunk(chunk: StreamChunk): MessageType | null {
  if (chunk.type === 'USER') return 'USER'
  if (chunk.type === 'ASSISTANT') return 'ASSISTANT'
  if (chunk.type === 'ASSISSTANT') return 'ASSISSTANT'
  if (chunk.type === 'CHATBOT') return 'CHATBOT'
  if (chunk.type === 'FUNCTION_CALL') return 'FUNCTION_CALL'
  if (chunk.type === 'FUNCTION_RETURN') return 'FUNCTION_RETURN'
  if (chunk.type === 'ERROR') return 'ERROR'
  return null
}

function isSessionInfoChunk(value: unknown): value is SessionInfoChunk {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: string }).type === 'SESSION_INFO'
  )
}

function safeParseJson(line: string): unknown | null {
  try {
    return JSON.parse(line)
  } catch {
    return null
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null
  }
  return value as Record<string, unknown>
}

function extractAssistantText(value: unknown): string | null {
  const record = asRecord(value)
  if (!record) return null

  if (record.type === 'USER') return null

  if (typeof record.content === 'string' && record.content.trim()) {
    return record.content
  }
  if (typeof record.message === 'string' && record.message.trim()) {
    return record.message
  }

  if (Array.isArray(record.messages)) {
    for (let i = record.messages.length - 1; i >= 0; i -= 1) {
      const msg = record.messages[i]
      if (!msg || typeof msg !== 'object') continue
      const msgRecord = msg as Record<string, unknown>
      const type = msgRecord.type
      const content = msgRecord.content
      if (
        (type === 'ASSISTANT' || type === 'ASSISSTANT' || type === 'CHATBOT') &&
        typeof content === 'string' &&
        content.trim()
      ) {
        return content
      }
    }
  }

  return null
}

function extractErrorText(value: unknown): string {
  const record = asRecord(value)
  if (!record) return 'Backend error'

  const direct =
    (typeof record.content === 'string' && record.content) ||
    (typeof record.message === 'string' && record.message) ||
    (typeof record.error === 'string' && record.error) ||
    (typeof record.detail === 'string' && record.detail)

  if (direct) return direct

  if (record.error && typeof record.error === 'object') {
    try {
      return JSON.stringify(record.error)
    } catch {
      return 'Backend error'
    }
  }

  try {
    return JSON.stringify(record)
  } catch {
    return 'Backend error'
  }
}

function getChallengeToken(): string | null {
  const token = import.meta.env.VITE_CHALLENGE_TOKEN as string | undefined
  if (token && token.trim()) return token.trim()
  return null
}

export default function App() {
  const [debugMode, setDebugMode] = useState(false)
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [liveAssistantText, setLiveAssistantText] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  const hiddenDebugCount = useMemo(
    () =>
      messages.filter(
        (msg) =>
          msg.type === 'FUNCTION_CALL' || msg.type === 'FUNCTION_RETURN',
      ).length,
    [messages],
  )

  const visibleMessages = useMemo(
    () =>
      messages.filter((msg) => {
        if (msg.type === 'FUNCTION_CALL' || msg.type === 'FUNCTION_RETURN') {
          return debugMode
        }
        return true
      }),
    [debugMode, messages],
  )

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, liveAssistantText])

  async function sendMessage(event: FormEvent) {
    event.preventDefault()
    if (!input.trim() || isStreaming) return

    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      type: 'USER',
      content: input.trim(),
    }

    setMessages((prev) => [...prev, userMessage])
    setInput('')
    setError(null)
    setIsStreaming(true)

    const requestMessage = userMessage.content
    const controller = new AbortController()
    abortRef.current = controller

    try {
      const apiUrl = import.meta.env.VITE_API_URL as string | undefined
      if (!apiUrl) {
        throw new Error('Missing VITE_API_URL in env')
      }

      const isNewChat = !sessionId
      const url = isNewChat
        ? `${apiUrl}/chats/new`
        : `${apiUrl}/chats/${sessionId}/send`

      const challengeToken = getChallengeToken()

      const response = await fetch(url, {
        method: isNewChat ? 'POST' : 'PUT',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/x-ndjson',
          ...(challengeToken ? { 'challenge-token': challengeToken } : {}),
        },
        body: JSON.stringify({
          message: requestMessage,
          memory: false,
          noFunctions: false,
          chatModel: DEFAULT_CHAT_MODEL.model,
          chatModelType: DEFAULT_CHAT_MODEL.type,
          suggModel: DEFAULT_SUGG_MODEL.model,
          suggModelType: DEFAULT_SUGG_MODEL.type,
        }),
      })

      if (!response.ok) {
        throw new Error(`Request failed (${response.status})`)
      }

      const reader = response.body?.getReader()
      if (!reader) {
        throw new Error('No stream reader available')
      }

      const decoder = new TextDecoder('utf-8')
      let buffer = ''
      let streamedAssistantText = ''
      let pendingCardData: CardData | null = null

      const appendAssistantChunk = (textChunk: string) => {
        console.log('[challenge][stream][append-chunk]', textChunk)
        streamedAssistantText += textChunk
        setLiveAssistantText(streamedAssistantText)
      }

      const appendAssistantMessage = (textValue: string, cards?: CardData) => {
        console.log('[challenge][stream][append-message]', textValue, cards ?? null)
        setMessages((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            type: 'ASSISTANT',
            content: textValue,
            cards,
          },
        ])
      }

      const flushLiveAssistantText = () => {
        if (streamedAssistantText.trim() || pendingCardData) {
          appendAssistantMessage(streamedAssistantText, pendingCardData ?? undefined)
        }
        streamedAssistantText = ''
        pendingCardData = null
        setLiveAssistantText('')
      }

      const processParsedChunk = (parsed: unknown) => {
        const cardData = extractCardData(parsed)
        if (cardData) {
          console.log('[challenge][stream][card-data-found]', cardData)
          pendingCardData = cardData
        }

        if (isSessionInfoChunk(parsed)) {
          if (parsed.session_id) {
            setSessionId(parsed.session_id)
          }
          flushLiveAssistantText()
          return
        }

        const parsedRecord = asRecord(parsed)
        if (!parsedRecord) return

        if (typeof parsedRecord.sessionId === 'string' && parsedRecord.sessionId) {
          setSessionId(parsedRecord.sessionId)
        }

        const chunk = parsedRecord as StreamChunk
        const type = messageTypeFromChunk(chunk)
        const chunkContent = typeof chunk.content === 'string' ? chunk.content : null

        if ((chunk.fragment === true || chunk.fragment === 'true') && chunkContent) {
          appendAssistantChunk(chunkContent)
          return
        }

        if (chunk.end_of_content === true) {
          flushLiveAssistantText()
          return
        }

        if (type === 'FUNCTION_CALL' || type === 'FUNCTION_RETURN') {
          setMessages((prev) => [
            ...prev,
            {
              id: crypto.randomUUID(),
              type,
              content: JSON.stringify(chunk),
            },
          ])
          return
        }

        const isAssistantType =
          type === 'ASSISTANT' || type === 'ASSISSTANT' || type === 'CHATBOT'
        const hasFragmentFlag =
          chunk.fragment === true || chunk.fragment === 'true'
        const likelyChunkedAssistant =
          hasFragmentFlag || typeof chunk.i === 'number'

        if (isAssistantType && chunkContent !== null) {
          if (likelyChunkedAssistant) {
            appendAssistantChunk(chunkContent)
          } else {
            appendAssistantMessage(chunkContent, pendingCardData ?? undefined)
            pendingCardData = null
          }
          return
        }

        if (type === 'ERROR') {
          const errorText = extractErrorText(parsedRecord)
          setMessages((prev) => [
            ...prev,
            {
              id: crypto.randomUUID(),
              type: 'ERROR',
              content: errorText,
            },
          ])
          setError(errorText)
          return
        }

        const fallbackAssistantText = extractAssistantText(parsedRecord)
        if (fallbackAssistantText) {
          appendAssistantMessage(fallbackAssistantText, pendingCardData ?? undefined)
          pendingCardData = null
        }
      }

      const parseLine = (rawLine: string) => {
        const line = rawLine.trim()
        if (!line) return

        console.log('[challenge][stream][raw-line]', line)

        const normalized = line.startsWith('data:')
          ? line.slice(5).trim()
          : line
        if (!normalized) return

        const parsed = safeParseJson(normalized)
        if (!parsed) {
          console.log('[challenge][stream][parse-failed]', normalized)
          return
        }
        console.log('[challenge][stream][parsed-chunk]', parsed)
        processParsedChunk(parsed)
      }

      while (true) {
        const { done, value } = await reader.read()
        if (done) {
          const finalRaw = decoder.decode()
          if (finalRaw) buffer += finalRaw
          if (buffer.trim()) {
            parseLine(buffer)
          }
          flushLiveAssistantText()
          break
        }

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''

        for (const rawLine of lines) {
          parseLine(rawLine)
        }
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        setError((e as Error).message)
      }
    } finally {
      setIsStreaming(false)
      setLiveAssistantText('')
      abortRef.current = null
    }
  }

  function renderCards(cards: CardData) {
    if (cards.type === 'jobs') {
      return (
          <div className="card-grid">
            {(cards.items as NormalizedJob[]).map((job, i) => (
                <JobCell key={`${job.title}-${job.company}-${i}`} {...job} />
            ))}
          </div>
      )
    }
    return (
        <div className="card-grid">
          {(cards.items as NormalizedCourse[]).map((course, i) => (
              <CourseCell key={`${course.title}-${course.provider}-${i}`} {...course} />
          ))}
        </div>
    )
  }

  function renderMessage(message: ChatMessage) {
    if (message.type === 'USER') {
      return <div className="msg user">{message.content}</div>
    }

    const className =
        message.type === 'FUNCTION_CALL' || message.type === 'FUNCTION_RETURN'
            ? 'msg debug'
            : `msg assistant${message.cards ? ' has-cards' : ''}`

    return (
        <div className={className}>
          {message.content && !message.cards ? (
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {message.content}
              </ReactMarkdown>
          ) : null}
          {message.cards ? renderCards(message.cards) : null}
        </div>
    )
  }

  return (
      <div className="app">
        <div className="topbar">
          <h1>Chat Challenge</h1>
          <label className="toggle">
            <span>debugMode</span>
            <input
                type="checkbox"
                checked={debugMode}
                onChange={(event) => setDebugMode(event.target.checked)}
            />
          </label>
        </div>

        <div className="meta">Session: {sessionId || 'new'}</div>
        {!debugMode && hiddenDebugCount > 0 ? (
            <div className="meta">
              {hiddenDebugCount} debug event(s) hidden. Turn on `debugMode` to inspect
              raw function payloads.
            </div>
        ) : null}

        <div className="chat">
          {visibleMessages.map((message) => (
              <div key={message.id}>
                {renderMessage(message)}
              </div>
          ))}
          {liveAssistantText ? (
              <div className="msg assistant">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {liveAssistantText}
                </ReactMarkdown>
              </div>
          ) : null}
          <div ref={bottomRef} />
        </div>

        {error ? <div className="error">{error}</div> : null}

        <form className="composer" onSubmit={sendMessage}>
        <textarea
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Send a message"
            disabled={isStreaming}
        />
          <button type="submit" disabled={isStreaming || !input.trim()}>
            {isStreaming ? 'Streaming...' : 'Send'}
          </button>
        </form>
      </div>
  )
}
