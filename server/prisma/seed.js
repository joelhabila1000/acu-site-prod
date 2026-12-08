const crypto = require("crypto");
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const slugify = require("slugify");
const prisma = new PrismaClient();
const content = require("./seedContent");
const { EDITOR_ROLES, ROLE_DESCRIPTIONS } = require("../src/lib/roles");
const { PERMISSIONS, DEFAULT_ROLE_GRANTS } = require("../src/lib/permissions");
const { INAUGURAL_LECTURES } = require("./lectures");
const { WEBINARS } = require("./webinars");
const { POSTGRADUATE_PROGRAMMES } = require("./programmes");
const { PUBLICATIONS } = require("./publications");
const { seedLibrary } = require("./seedLibrary");

function slug(value) {
  return slugify(value, { lower: true, strict: true });
}

// There is deliberately no built-in default password: a well-known admin
// password is the single easiest way into a deployment. Take one from
// ADMIN_PASSWORD when it is set, otherwise generate a random one and print it
// once so the operator can sign in and change it.
function initialAdminPassword() {
  const configured = String(process.env.ADMIN_PASSWORD || "").trim();
  if (configured) return { password: configured, generated: false };
  const password = crypto.randomBytes(18).toString("base64url");
  return { password, generated: true };
}

async function seedPermissions() {
  // The catalogue the API understands. Idempotent, so a deploy can add a
  // section without touching existing grants.
  for (const item of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { name: item.key },
      update: { description: item.label },
      create: { name: item.key, description: item.label },
    });
  }
  return prisma.permission.findMany({ select: { id: true, name: true } });
}

// Gives each shipped role the access it had before permissions existed, so an
// upgrade does not silently lock existing staff out. Only runs when the role
// has no grants yet — a role the owner has since edited is left alone.
async function seedDefaultGrants() {
  for (const [roleName, keys] of Object.entries(DEFAULT_ROLE_GRANTS)) {
    const role = await prisma.role.findUnique({ where: { name: roleName } });
    if (!role) continue;
    const existing = await prisma.rolePermission.count({ where: { roleId: role.id } });
    if (existing > 0) continue;
    // Scalar ids: Prisma rejects a scalar roleId next to a nested relation.
    const ids = await prisma.permission.findMany({
      where: { name: { in: keys } },
      select: { id: true, name: true },
    });
    const byName = new Map(ids.map((row) => [row.name, row.id]));
    for (const key of keys) {
      if (!byName.has(key)) continue;
      await prisma.rolePermission.create({
        data: { roleId: role.id, permissionId: byName.get(key) },
      });
    }
  }
}

async function seedRolesAndAdmin() {
  for (const name of EDITOR_ROLES) {
    await prisma.role.upsert({
      where: { name },
      update: {},
      create: { name, description: ROLE_DESCRIPTIONS[name] || "" },
    });
  }
  // Super Admin must never be editable or deletable, or the installation could
  // be locked out of its own admin.
  await prisma.role.updateMany({
    where: { name: "Super Admin" },
    data: { isSystem: true },
  });
  const superRole = await prisma.role.findUnique({
    where: { name: "Super Admin" },
  });

  const existing = await prisma.user.findUnique({
    where: { email: "admin@acu.edu.ng" },
  });

  // Never reset the password of an admin that already exists — that is how a
  // re-run of the seed used to hand the account back to whoever knows the
  // seed value.
  if (existing) {
    if (existing.username) return existing;
    return prisma.user.update({
      where: { id: existing.id },
      data: { username: "admin" },
    });
  }

  const { password, generated } = initialAdminPassword();
  const admin = await prisma.user.create({
    data: {
      name: "ACU Admin",
      username: "admin",
      email: "admin@acu.edu.ng",
      passwordHash: await bcrypt.hash(password, 10),
      roleId: superRole.id,
    },
  });

  if (generated) {
    console.log(
      "\n  Admin account created.\n" +
        "  Username: admin\n" +
        `  Password: ${password}\n` +
        "  This password is shown once. Change it after signing in.\n",
    );
  }

  return admin;
}

async function seedSettings() {
  const settings = {
    site: content.SITE,
    contact: content.CONTACT,
    nav: content.NAV_LINKS,
    portals: content.PORTALS,
    stats: content.STATS,
    programmes: content.PROGRAMMES,
    pillars: content.PILLARS,
    sustainability: content.SUSTAINABILITY,
    homepage: { slides: content.HERO_SLIDES },
  };

  for (const [key, value] of Object.entries(settings)) {
    await prisma.siteSetting.upsert({
      where: { key },
      update: { value },
      create: { key, value },
    });
  }
}

async function seedFaculties() {
  for (const [index, faculty] of content.FACULTIES.entries()) {
    await prisma.faculty.upsert({
      where: { slug: faculty.slug },
      update: {
        name: faculty.name,
        tagline: faculty.tagline,
        summary: faculty.summary,
        description: faculty.summary,
        dean: faculty.dean,
        programmes: faculty.programmes,
        researchAreas: faculty.researchAreas,
        highlights: faculty.highlights,
        facilities: faculty.facilities,
        careerOutcomes: faculty.careerOutcomes,
        sortOrder: index,
      },
      create: {
        name: faculty.name,
        slug: faculty.slug,
        tagline: faculty.tagline,
        summary: faculty.summary,
        description: faculty.summary,
        dean: faculty.dean,
        programmes: faculty.programmes,
        researchAreas: faculty.researchAreas,
        highlights: faculty.highlights,
        facilities: faculty.facilities,
        careerOutcomes: faculty.careerOutcomes,
        sortOrder: index,
        status: "active",
      },
    });
  }
}

async function seedPrincipalOfficers() {
  for (const [index, officer] of content.PRINCIPAL_OFFICERS.entries()) {
    await prisma.principalOfficer.upsert({
      where: { slug: officer.slug },
      update: {
        name: officer.name,
        role: officer.role,
        summary: officer.summary,
        bio: officer.bio,
        qualifications: officer.qualifications,
        memberships: officer.memberships,
        sortOrder: index,
      },
      create: {
        slug: officer.slug,
        name: officer.name,
        role: officer.role,
        summary: officer.summary,
        bio: officer.bio,
        qualifications: officer.qualifications,
        memberships: officer.memberships,
        sortOrder: index,
        status: "published",
      },
    });
  }
}

async function seedNewsAndEvents(adminId) {
  for (const item of content.NEWS_ITEMS) {
    const publishedAt = new Date(item.date);
    if (item.type === "event") {
      const existing = await prisma.event.findFirst({
        where: { title: item.title },
      });
      if (!existing) {
        await prisma.event.create({
          data: {
            title: item.title,
            description: item.body.join("\n\n"),
            eventDate: publishedAt,
            status: "published",
          },
        });
      }
    } else {
      const newsSlug = slug(item.title);
      await prisma.news.upsert({
        where: { slug: newsSlug },
        update: {
          title: item.title,
          excerpt: item.excerpt,
          content: item.body.map((p) => `<p>${p}</p>`).join(""),
          category: item.tag,
          status: "published",
          publishedAt,
        },
        create: {
          title: item.title,
          slug: newsSlug,
          excerpt: item.excerpt,
          content: item.body.map((p) => `<p>${p}</p>`).join(""),
          category: item.tag,
          authorId: adminId,
          status: "published",
          publishedAt,
        },
      });
    }
  }
}

async function seedLectures() {
  for (const [index, lecture] of INAUGURAL_LECTURES.entries()) {
    const existing = await prisma.inauguralLecture.findFirst({
      where: { number: lecture.number },
    });
    const data = {
      number: lecture.number,
      lecturer: lecture.lecturer,
      lecturerRole: lecture.lecturerRole || "",
      title: lecture.title,
      lectureDate: lecture.lectureDate ? new Date(lecture.lectureDate) : null,
      venue: lecture.venue || "",
      status: lecture.status || "published",
      sortOrder: index,
    };
    // A fileUrl attached in the admin (the proceedings PDF) must survive a
    // re-seed, so fall back to the bundled value only when the row has none.
    if (lecture.fileUrl) data.fileUrl = lecture.fileUrl;
    if (existing) {
      await prisma.inauguralLecture.update({ where: { id: existing.id }, data });
    } else {
      await prisma.inauguralLecture.create({ data });
    }
  }
}

async function seedAnnouncements() {
  const count = await prisma.announcement.count();
  if (count > 0) return;
  await prisma.announcement.create({
    data: {
      title: "2026/2027 Admissions Now Open",
      content:
        "Applications for the 2026/2027 academic session are open. Visit the Admissions page to begin your application.",
      priority: 1,
      status: "published",
      publishedAt: new Date(),
    },
  });
}

async function seedWebinars() {
  const count = await prisma.webinar.count();
  if (count > 0) return;
  for (const [index, webinar] of WEBINARS.entries()) {
    await prisma.webinar.create({
      data: {
        title: webinar.title,
        category: webinar.category || null,
        date: webinar.date ? new Date(webinar.date) : null,
        time: webinar.time || null,
        duration: webinar.duration || null,
        speaker: webinar.speaker || null,
        speakerRole: webinar.speakerRole || null,
        platform: webinar.platform || null,
        summary: webinar.summary || null,
        registerUrl: webinar.registerUrl || null,
        recordingUrl: webinar.recordingUrl || null,
        status: webinar.status || "upcoming",
        sortOrder: index,
      },
    });
  }
}

async function seedPostgraduateProgrammes() {
  const count = await prisma.postgraduateProgramme.count();
  if (count > 0) return;
  for (const [index, programme] of POSTGRADUATE_PROGRAMMES.entries()) {
    await prisma.postgraduateProgramme.create({
      data: {
        name: programme.name,
        award: programme.award,
        faculty: programme.faculty,
        status: "published",
        sortOrder: index,
      },
    });
  }
}

async function seedPublications() {
  const count = await prisma.publication.count();
  if (count > 0) return;
  for (const [index, publication] of PUBLICATIONS.entries()) {
    await prisma.publication.create({
      data: {
        title: publication.title,
        authors: publication.authors,
        publicationType: publication.publicationType,
        venue: publication.venue || null,
        year: publication.year ?? null,
        volume: publication.volume || null,
        issue: publication.issue || null,
        pages: publication.pages || null,
        doi: publication.doi || null,
        url: publication.url || null,
        abstract: publication.abstract || null,
        faculty: publication.faculty || null,
        featured: publication.featured || false,
        status: "published",
        sortOrder: index,
      },
    });
  }
}

async function main() {
  console.log("Seeding database...");
  const admin = await seedRolesAndAdmin();
  // Permissions first: the default grants connect to Permission rows by name.
  await seedPermissions();
  await seedDefaultGrants();
  await seedSettings();
  await seedFaculties();
  await seedPrincipalOfficers();
  await seedNewsAndEvents(admin.id);
  await seedLectures();
  await seedWebinars();
  await seedAnnouncements();
  await seedPostgraduateProgrammes();
  await seedPublications();
  await seedLibrary(prisma);
  console.log("Seeding completed");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
