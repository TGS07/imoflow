import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'

// Tirar a tag «Retirado · <pipeline>» de um contacto (o registo é criado por
// trigger quando a lead é apagada). ?pipeline_id= limpa só essa pipeline;
// sem filtro limpa todas. RLS restringe à agência do utilizador.
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const pipelineId = new URL(request.url).searchParams.get('pipeline_id')
  let query = supabase.from('contact_pipeline_removals').delete().eq('person_id', id)
  if (pipelineId) query = query.eq('pipeline_id', pipelineId)

  const { error } = await query
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return new Response(null, { status: 204 })
}
