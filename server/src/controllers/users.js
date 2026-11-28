const prisma = require('../lib/prisma')
const bcrypt = require('bcryptjs')
const { parsePage, parseTake, pageWindow } = require("../lib/pagination");

// The shape a user is ever returned in. `passwordHash` is deliberately absent:
// bcrypt hashes are offline-crackable, and nothing in the admin UI needs one.
const PUBLIC_USER = { id: true, name: true, username: true, email: true, role: true, status: true, createdAt: true }

async function list(req,res){
  const { q } = req.query
  const where = {}
  if(q) where.OR = [{ name: { contains: q } }, { email: { contains: q } }, { username: { contains: q } }]
  const { take, skip } = pageWindow(parsePage(req.query.page), parseTake(req.query.per))
  const [items, total] = await Promise.all([
    prisma.user.findMany({ where, include:{ role:true }, take, skip, orderBy:{ createdAt: 'desc' } }),
    prisma.user.count({ where })
  ])
  res.json({ data: items.map(u=>({ id:u.id, name:u.name, username:u.username, email:u.email, role:u.role, status:u.status, createdAt:u.createdAt })), total })
}

async function get(req,res){
  const id = Number(req.params.id)
  const user = await prisma.user.findUnique({ where:{ id }, select: PUBLIC_USER })
  if(!user) return res.status(404).json({ error: 'Not found' })
  res.json(user)
}

async function create(req,res){
  const { name, username, email, password, roleId } = req.body
  if(!name || !email || !password) return res.status(400).json({ error: 'Missing required fields' })
  const existing = await prisma.user.findUnique({ where:{ email } })
  if(existing) return res.status(400).json({ error: 'Email already in use' })
  if(username){
    const taken = await prisma.user.findUnique({ where:{ username } })
    if(taken) return res.status(400).json({ error: 'Username already in use' })
  }
  const passwordHash = await bcrypt.hash(password, 10)
  const user = await prisma.user.create({ data:{ name, username: username || null, email, passwordHash, roleId: Number(roleId) } })
  res.json({ id: user.id, name: user.name, username: user.username, email: user.email })
}

async function update(req,res){
  const id = Number(req.params.id)
  const body = req.body || {}
  // Allow-list rather than `data: body`, which would write any column the
  // caller names — including `passwordHash`, bypassing the bcrypt step below.
  const data = {}
  for (const key of ["name", "email", "status"]) {
    if (body[key] !== undefined) data[key] = body[key]
  }
  if (body.roleId) data.roleId = Number(body.roleId)
  if(body.password){
    data.passwordHash = await bcrypt.hash(body.password, 10)
  }
  // An emptied username field clears it; the caller falls back to email.
  if(body.username !== undefined) data.username = String(body.username).trim() || null
  const updated = await prisma.user.update({ where:{ id }, data })
  res.json({ id: updated.id, name: updated.name, username: updated.username, email: updated.email })
}

async function remove(req,res){
  const id = Number(req.params.id)
  await prisma.user.delete({ where:{ id } })
  res.json({ success: true })
}

function handle(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)
}

module.exports = {
  list: handle(list),
  get: handle(get),
  create: handle(create),
  update: handle(update),
  remove: handle(remove),
}
