#!/usr/bin/env node

/**
 * Payload Block Thumbnails CLI
 *
 * Commands:
 *   init      - Initialize thumbnail generation in your project
 *   generate  - Generate thumbnails for all blocks
 *   scan      - Scan and list all blocks in your project
 */

import { program } from 'commander'
import chalk from 'chalk'
import * as fs from 'fs'
import * as path from 'path'
import { glob } from 'glob'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const TEMPLATES_DIR = path.join(__dirname, '..', 'templates')

// Mock data generators for different field types
const mockGenerators = {
  text: (field) => {
    const name = field.name?.toLowerCase() || ''
    if (name.includes('title')) return 'Example Title'
    if (name.includes('name')) return 'John Doe'
    if (name.includes('email')) return 'example@email.com'
    if (name.includes('phone')) return '+49 123 456789'
    if (name.includes('url') || name.includes('link')) return 'https://example.com'
    if (name.includes('button')) return 'Click Here'
    if (name.includes('label')) return 'Label Text'
    if (name.includes('subtitle')) return 'A compelling subtitle'
    if (name.includes('heading')) return 'Section Heading'
    return 'Lorem ipsum dolor sit amet'
  },
  textarea: () => 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.',
  richText: () => ({
    root: {
      type: 'root',
      children: [
        {
          type: 'paragraph',
          children: [{ text: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation.' }],
        },
      ],
    },
  }),
  number: (field) => {
    const name = field.name?.toLowerCase() || ''
    if (name.includes('year')) return 2024
    if (name.includes('price')) return 99.99
    if (name.includes('count') || name.includes('quantity')) return 5
    if (name.includes('percent')) return 75
    return 42
  },
  checkbox: () => true,
  select: (field) => {
    // Try to get first option value
    return field.options?.[0]?.value || field.options?.[0] || 'option1'
  },
  radio: (field) => {
    return field.options?.[0]?.value || field.options?.[0] || 'option1'
  },
  date: () => '2024-01-15',
  email: () => 'example@email.com',
  code: () => 'const greeting = "Hello World";',
  json: () => ({ key: 'value' }),
  point: () => [52.52, 13.405], // Berlin coordinates
  upload: (field, depth, index = 0) => ({
    id: `placeholder-${index + 1}`,
    url: `/placeholder-${(index % 3) + 1}.svg`,
    alt: 'Placeholder image',
    width: 1200,
    height: 800,
    mimeType: 'image/svg+xml',
    filename: `placeholder-${(index % 3) + 1}.svg`,
  }),
  relationship: (field) => ({
    id: 'related-1',
    title: 'Related Item',
  }),
  blocks: () => [],
  array: (field, depth = 0) => {
    if (depth > 2) return [] // Prevent infinite recursion
    const items = []
    // Generate 2 items with different indices for unique images
    for (let i = 0; i < 2; i++) {
      const item = {}
      if (field.fields) {
        for (const subField of field.fields) {
          const value = generateMockValue(subField, depth + 1, i)
          if (value !== undefined) {
            item[subField.name] = value
          }
        }
      }
      items.push(item)
    }
    return items
  },
  group: (field, depth = 0) => {
    if (depth > 2) return {}
    const group = {}
    if (field.fields) {
      for (const subField of field.fields) {
        const value = generateMockValue(subField, depth + 1)
        if (value !== undefined) {
          group[subField.name] = value
        }
      }
    }
    return group
  },
  row: (field, depth = 0) => {
    // Row is just a layout wrapper, process its fields
    const result = {}
    if (field.fields) {
      for (const subField of field.fields) {
        const value = generateMockValue(subField, depth)
        if (value !== undefined) {
          result[subField.name] = value
        }
      }
    }
    return result
  },
  collapsible: (field, depth = 0) => {
    const result = {}
    if (field.fields) {
      for (const subField of field.fields) {
        const value = generateMockValue(subField, depth)
        if (value !== undefined) {
          result[subField.name] = value
        }
      }
    }
    return result
  },
  tabs: (field, depth = 0) => {
    const result = {}
    if (field.tabs) {
      for (const tab of field.tabs) {
        if (tab.fields) {
          for (const subField of tab.fields) {
            const value = generateMockValue(subField, depth)
            if (value !== undefined) {
              result[subField.name] = value
            }
          }
        }
      }
    }
    return result
  },
}

function generateMockValue(field, depth = 0, index = 0) {
  if (!field || !field.type) return undefined

  const generator = mockGenerators[field.type]
  if (generator) {
    return generator(field, depth, index)
  }

  // Fallback for unknown types
  return null
}

function parseFieldsFromConfig(content) {
  const fields = []

  // Match field definitions with type and name
  const fieldRegex = /\{\s*name:\s*['"]([^'"]+)['"]\s*,\s*type:\s*['"]([^'"]+)['"]([^}]*)\}/gs
  let match

  while ((match = fieldRegex.exec(content)) !== null) {
    const [fullMatch, name, type, rest] = match
    const field = { name, type }

    // Try to extract options for select/radio fields
    const optionsMatch = rest.match(/options:\s*\[([\s\S]*?)\]/)
    if (optionsMatch) {
      const optionsStr = optionsMatch[1]
      const optionValues = []
      const valueMatches = optionsStr.matchAll(/value:\s*['"]([^'"]+)['"]/g)
      for (const vm of valueMatches) {
        optionValues.push(vm[1])
      }
      if (optionValues.length > 0) {
        field.options = optionValues.map(v => ({ value: v }))
      }
    }

    fields.push(field)
  }

  // Also try alternative format: type first, then name
  const altFieldRegex = /\{\s*type:\s*['"]([^'"]+)['"]\s*,\s*name:\s*['"]([^'"]+)['"]([^}]*)\}/gs

  while ((match = altFieldRegex.exec(content)) !== null) {
    const [fullMatch, type, name, rest] = match
    // Check if we already have this field
    if (!fields.find(f => f.name === name)) {
      const field = { name, type }
      fields.push(field)
    }
  }

  return fields
}

function generateBlockMockData(slug, fields) {
  const mockData = { blockType: slug }

  for (const field of fields) {
    const value = generateMockValue(field)
    if (value !== undefined && field.name !== 'blockType') {
      mockData[field.name] = value
    }
  }

  return mockData
}

function findComponentExport(componentPath) {
  if (!fs.existsSync(componentPath)) {
    return null
  }

  const content = fs.readFileSync(componentPath, 'utf-8')

  // Try to find named export: export const ComponentName or export function ComponentName
  const namedExportMatch = content.match(/export\s+(?:const|function)\s+(\w+)/)
  if (namedExportMatch) {
    return { name: namedExportMatch[1], isDefault: false }
  }

  // Try to find default export with name: export default function ComponentName
  const defaultFuncMatch = content.match(/export\s+default\s+function\s+(\w+)/)
  if (defaultFuncMatch) {
    return { name: defaultFuncMatch[1], isDefault: true }
  }

  // Try to find default export: export default ComponentName
  const defaultExportMatch = content.match(/export\s+default\s+(\w+)/)
  if (defaultExportMatch) {
    return { name: defaultExportMatch[1], isDefault: true }
  }

  return null
}

function generatePageTsx(blocks) {
  const imports = []
  const componentMap = []

  for (const block of blocks) {
    if (block.componentExport) {
      const { name, isDefault } = block.componentExport
      const importPath = `@/blocks/${block.folder}/Component`

      if (isDefault) {
        imports.push(`import ${name} from '${importPath}'`)
      } else {
        imports.push(`import { ${name} } from '${importPath}'`)
      }

      componentMap.push(`  ${block.slug}: ${name},`)
    }
  }

  return `/**
 * Block Preview Page
 * Renders individual blocks for thumbnail generation
 *
 * Auto-generated by payload-block-thumbnails
 */

import React from 'react'
import { notFound } from 'next/navigation'
import { blockMockData, blockSlugs } from './mockData'

// Block component imports
${imports.join('\n')}

// Map slugs to components
const blockComponents: Record<string, React.ComponentType<any>> = {
${componentMap.join('\n')}
}

export async function generateStaticParams() {
  return blockSlugs.map((slug) => ({ slug }))
}

export const dynamic = 'force-dynamic'

type Args = {
  params: Promise<{ slug: string }>
}

export default async function BlockPreviewPage({ params }: Args) {
  const { slug } = await params

  const Component = blockComponents[slug]
  const mockData = blockMockData[slug]

  if (!Component || !mockData) {
    return (
      <div className="min-h-screen bg-gray-900 flex items-center justify-center">
        <div className="text-center">
          <div className="text-6xl mb-4 text-amber-500">{slug}</div>
          <div className="text-gray-400">Block Preview</div>
          <div className="text-gray-600 text-sm mt-2">Component not registered</div>
        </div>
      </div>
    )
  }

  return (
    <div className="block-preview" data-block-slug={slug}>
      {/* @ts-expect-error Mock data types may not match exactly */}
      <Component {...mockData} />
    </div>
  )
}
`
}

program
  .name('payload-block-thumbnails')
  .description('Generate block thumbnails for Payload CMS admin')
  .version('1.4.0')

// INIT command
program
  .command('init')
  .description('Initialize thumbnail generation in your Payload CMS project')
  .option('-f, --force', 'Overwrite existing files')
  .action(async (options) => {
    console.log(chalk.blue('\n🎨 Payload Block Thumbnails - Init\n'))

    const cwd = process.cwd()

    // Check if this is a Payload project
    const packageJsonPath = path.join(cwd, 'package.json')
    if (!fs.existsSync(packageJsonPath)) {
      console.log(chalk.red('❌ No package.json found. Are you in a Node.js project?'))
      process.exit(1)
    }

    const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf-8'))
    const hasPayload = packageJson.dependencies?.payload || packageJson.devDependencies?.payload

    if (!hasPayload) {
      console.log(chalk.yellow('⚠️  Payload CMS not found in dependencies. Continuing anyway...'))
    }

    // Create directories
    const dirs = [
      'scripts',
      'public/thumbnails',
      'src/app/(frontend)/block-preview/[slug]'
    ]

    for (const dir of dirs) {
      const fullPath = path.join(cwd, dir)
      if (!fs.existsSync(fullPath)) {
        fs.mkdirSync(fullPath, { recursive: true })
        console.log(chalk.green(`✅ Created: ${dir}`))
      } else {
        console.log(chalk.gray(`⏭️  Exists: ${dir}`))
      }
    }

    // Copy template files
    const templates = [
      { src: 'generate-thumbnails.ts', dest: 'scripts/generate-thumbnails.ts' },
      { src: 'block-preview-page.tsx', dest: 'src/app/(frontend)/block-preview/[slug]/page.tsx' },
      { src: 'mockData.ts', dest: 'src/app/(frontend)/block-preview/[slug]/mockData.ts' }
    ]

    for (const template of templates) {
      const srcPath = path.join(TEMPLATES_DIR, template.src)
      const destPath = path.join(cwd, template.dest)

      if (fs.existsSync(destPath) && !options.force) {
        console.log(chalk.yellow(`⏭️  Skipped (exists): ${template.dest}`))
        continue
      }

      if (fs.existsSync(srcPath)) {
        fs.copyFileSync(srcPath, destPath)
        console.log(chalk.green(`✅ Created: ${template.dest}`))
      } else {
        console.log(chalk.red(`❌ Template not found: ${template.src}`))
      }
    }

    // Add npm script if not exists
    if (!packageJson.scripts?.['generate:thumbnails']) {
      packageJson.scripts = packageJson.scripts || {}
      packageJson.scripts['generate:thumbnails'] = 'npx tsx scripts/generate-thumbnails.ts'
      fs.writeFileSync(packageJsonPath, JSON.stringify(packageJson, null, 2) + '\n')
      console.log(chalk.green('✅ Added npm script: generate:thumbnails'))
    }

    // Create placeholder images for mock data
    const placeholderColors = [
      { bg: '#3b82f6', fg: '#1e3a5f' },  // Blue
      { bg: '#10b981', fg: '#064e3b' },  // Green
      { bg: '#f59e0b', fg: '#78350f' },  // Amber
    ]

    for (let i = 0; i < 3; i++) {
      const { bg, fg } = placeholderColors[i]
      const placeholderSvg = `<svg width="1200" height="800" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="${bg}"/>
  <text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" fill="${fg}" font-family="system-ui, sans-serif" font-size="48" font-weight="600">Placeholder Image ${i + 1}</text>
</svg>`
      const placeholderPath = path.join(cwd, 'public', `placeholder-${i + 1}.svg`)
      if (!fs.existsSync(placeholderPath) || options.force) {
        fs.writeFileSync(placeholderPath, placeholderSvg)
        console.log(chalk.green(`✅ Created: public/placeholder-${i + 1}.svg`))
      }
    }

    console.log(chalk.blue('\n📋 Next steps:\n'))
    console.log('1. Run: ' + chalk.cyan('npx payload-block-thumbnails scan'))
    console.log('   This will list all blocks and generate mockData.ts\n')
    console.log('2. Edit: ' + chalk.cyan('src/app/(frontend)/block-preview/[slug]/mockData.ts'))
    console.log('   Add mock data for each block\n')
    console.log('3. Run: ' + chalk.cyan('npm run dev'))
    console.log('   Start your dev server\n')
    console.log('4. Run: ' + chalk.cyan('npm run generate:thumbnails'))
    console.log('   Generate the thumbnails\n')
  })

// SCAN command
program
  .command('scan')
  .description('Scan project for blocks and generate mock data + page.tsx')
  .option('-o, --output <path>', 'Output path for mockData.ts')
  .option('--no-auto', 'Disable automatic mock data generation')
  .option('--no-page', 'Skip page.tsx generation')
  .action(async (options) => {
    console.log(chalk.blue('\n🔍 Scanning for blocks...\n'))

    const cwd = process.cwd()
    const blocksDir = path.join(cwd, 'src', 'blocks')

    if (!fs.existsSync(blocksDir)) {
      console.log(chalk.red('❌ No src/blocks directory found'))
      process.exit(1)
    }

    // Find all config.ts files
    const configFiles = await glob(`${blocksDir}/*/config.ts`)
    const blocks = []

    for (const configFile of configFiles) {
      const content = fs.readFileSync(configFile, 'utf-8')
      const slugMatch = content.match(/slug:\s*['"]([^'"]+)['"]/)
      const blockFolder = path.basename(path.dirname(configFile))

      if (slugMatch) {
        const fields = parseFieldsFromConfig(content)

        // Find component export
        const componentPath = path.join(path.dirname(configFile), 'Component.tsx')
        const componentExport = findComponentExport(componentPath)

        blocks.push({
          folder: blockFolder,
          slug: slugMatch[1],
          configPath: configFile,
          hasImageURL: content.includes('imageURL'),
          fields: fields,
          componentExport: componentExport
        })
      }
    }

    console.log(chalk.green(`Found ${blocks.length} blocks:\n`))

    for (const block of blocks) {
      const status = block.hasImageURL ? chalk.green('✓ imageURL') : chalk.yellow('○ no imageURL')
      const componentStatus = block.componentExport
        ? chalk.green(`✓ ${block.componentExport.name}`)
        : chalk.red('✗ no component')
      const fieldCount = block.fields.length > 0 ? chalk.gray(`(${block.fields.length} fields)`) : ''
      console.log(`  ${chalk.cyan(block.slug.padEnd(25))} ${status.padEnd(20)} ${componentStatus} ${fieldCount}`)
    }

    const outputDir = path.join(cwd, 'src/app/(frontend)/block-preview/[slug]')

    // Ensure output directory exists
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true })
      console.log(chalk.green(`\n✅ Created: ${outputDir}`))
    }

    // Generate mockData
    const mockDataPath = options.output || path.join(outputDir, 'mockData.ts')

    let mockDataContent
    if (options.auto !== false) {
      console.log(chalk.blue('\n🤖 Auto-generating mock data based on field types...'))

      const mockDataEntries = blocks.map(block => {
        const mockData = generateBlockMockData(block.slug, block.fields)
        const jsonStr = JSON.stringify(mockData, null, 4)
          .split('\n')
          .map((line, i) => i === 0 ? line : '  ' + line)
          .join('\n')
        return `  ${block.slug}: ${jsonStr}`
      })

      mockDataContent = `// Mock data for block previews
// Auto-generated by payload-block-thumbnails
// Review and adjust the mock data as needed

export const blockMockData: Record<string, any> = {
${mockDataEntries.join(',\n\n')}
}

export const blockSlugs = Object.keys(blockMockData)
`
    } else {
      mockDataContent = `// Mock data for block previews
// Generated by payload-block-thumbnails
// Add your mock data for each block

export const blockMockData: Record<string, any> = {
${blocks.map(b => `  ${b.slug}: {
    blockType: '${b.slug}',
    // TODO: Add mock data for ${b.folder}
  },`).join('\n\n')}
}

export const blockSlugs = Object.keys(blockMockData)
`
    }

    fs.writeFileSync(mockDataPath, mockDataContent)
    console.log(chalk.green(`✅ Generated: mockData.ts`))

    // Generate page.tsx with component imports
    if (options.page !== false) {
      const blocksWithComponents = blocks.filter(b => b.componentExport)
      const blocksWithoutComponents = blocks.filter(b => !b.componentExport)

      if (blocksWithoutComponents.length > 0) {
        console.log(chalk.yellow(`\n⚠️  ${blocksWithoutComponents.length} blocks without Component.tsx:`))
        blocksWithoutComponents.forEach(b => console.log(chalk.gray(`   - ${b.folder}`)))
      }

      const pageTsxContent = generatePageTsx(blocks)
      const pageTsxPath = path.join(outputDir, 'page.tsx')
      fs.writeFileSync(pageTsxPath, pageTsxContent)
      console.log(chalk.green(`✅ Generated: page.tsx (${blocksWithComponents.length} components registered)`))
    }

    console.log(chalk.blue('\n📋 Next steps:'))
    console.log('1. Review and adjust mock data in mockData.ts')
    console.log('2. Start dev server: ' + chalk.cyan('npm run dev'))
    console.log('3. Generate thumbnails: ' + chalk.cyan('npm run generate:thumbnails'))
    console.log('4. Add imageURLs: ' + chalk.cyan('npx payload-block-thumbnails add-urls'))
  })

// ADD-IMAGEURL command
program
  .command('add-urls')
  .description('Add imageURL to all block configs')
  .option('--dry-run', 'Show what would be changed without making changes')
  .action(async (options) => {
    console.log(chalk.blue('\n🖼️  Adding imageURL to block configs...\n'))

    const cwd = process.cwd()
    const blocksDir = path.join(cwd, 'src', 'blocks')
    const configFiles = await glob(`${blocksDir}/*/config.ts`)

    let updated = 0
    let skipped = 0

    for (const configFile of configFiles) {
      let content = fs.readFileSync(configFile, 'utf-8')
      const slugMatch = content.match(/slug:\s*['"]([^'"]+)['"]/)

      if (!slugMatch) continue

      const slug = slugMatch[1]

      if (content.includes('imageURL')) {
        console.log(chalk.gray(`⏭️  ${slug} - already has imageURL`))
        skipped++
        continue
      }

      const imageURL = `/thumbnails/${slug}.png`
      const newContent = content.replace(
        /slug:\s*['"]([^'"]+)['"](,?)/,
        `slug: '$1',\n  imageURL: '${imageURL}'$2`
      )

      if (options.dryRun) {
        console.log(chalk.yellow(`🔍 ${slug} - would add imageURL: ${imageURL}`))
      } else {
        fs.writeFileSync(configFile, newContent)
        console.log(chalk.green(`✅ ${slug} - added imageURL: ${imageURL}`))
      }
      updated++
    }

    console.log(chalk.blue(`\n📊 Summary: ${updated} updated, ${skipped} skipped`))

    if (options.dryRun) {
      console.log(chalk.yellow('\n(Dry run - no files were modified)'))
    }
  })

// GENERATE command
program
  .command('generate')
  .description('Generate thumbnails (runs the generate script)')
  .option('-u, --url <url>', 'Base URL of dev server', 'http://localhost:3000')
  .action(async (options) => {
    console.log(chalk.blue('\n📸 Generating thumbnails...\n'))
    console.log(chalk.yellow('Please use: npm run generate:thumbnails'))
    console.log(chalk.gray('(The script needs to run in your project context)\n'))
  })

program.parse()
